import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { seriesPickedModels } from "../../../shared/cost/budget";
import {
  mayStartSend,
  refusedAtCeiling,
  stepPriceUsd,
  withRedoMaybeBilled,
} from "../../../shared/cost/ceiling";
import { type ChargeKind, withCharge } from "../../../shared/cost/charges";
import type { ResultCost } from "../../../shared/cost/rates";
import { answeredByTheServer, isNetworkError, retryDelayMs } from "../../../shared/net-error";
import { stepKey } from "../../../shared/paid-work";
import { pollTroubleVerdict } from "../../../shared/poll-trouble";
import {
  type CancelAsked,
  cancelAskedFor,
  downloadFailedMessage,
  type PollAnswer,
  pastDeadline,
  type RequestKind,
  resultLinkGone,
  timedOutMessage,
  unreadableResultMessage,
} from "../../../shared/request-deadline";
import {
  attachRecord,
  sendingOf,
  withoutSending,
  withSending,
} from "../../../shared/request-reconcile";
import {
  backOnline,
  type JobStep,
  keepModels,
  localWorkFailed,
  sentAgainAfterBusy,
  stepGaveUp,
  stepReportedFailure,
  type VideoJob,
  wentOffline,
  withCancelAsked,
} from "../../../shared/video-job";
import { speechSide, type VideoModel } from "../../../shared/video-models";
import { UncertainSubmission } from "../../fal";
import { type CancelOutcome, mayStillBeBilled } from "../../fal-queue";
import { getWorkspace } from "../../store";
import { attemptVerdict } from "../../submit-attempts";
import { audioPart, probeSeconds } from "../ffmpeg";
import type { StepPoll } from "../steps";
import { holdStep, underwayBesides } from "./slots";
import {
  actionsHeldUntil,
  clipRatesNow,
  fileExists,
  jobDir,
  jobs,
  nowIso,
  pollTroubles,
} from "./state";
import { update } from "./store";

let providerReachedAtMs: number | null = null;

export function charged(
  job: VideoJob,
  kind: ChargeKind,
  step: string,
  cost: Pick<ResultCost, "usd" | "billed">,
  requestId?: string,
): VideoJob {
  if (cost.usd === null) return job;
  return withCharge(job, {
    at: nowIso(),
    kind,
    step,
    usd: cost.usd,
    billed: cost.billed,
    ...(requestId ? { requestId } : {}),
  });
}

export const endedPastTheDeadline = (
  outcome: CancelOutcome,
  job: VideoJob,
  step: { segment: string } | { swap: string },
) =>
  mayStillBeBilled(outcome)
    ? stepGaveUp(job, step, timedOutMessage("clip"))
    : stepReportedFailure(job, step, timedOutMessage("clip"));

export const chargedIfStillBilled = (
  outcome: CancelOutcome,
  job: VideoJob,
  kind: ChargeKind,
  step: string,
  usd: number | null,
  requestId: string | undefined,
) =>
  mayStillBeBilled(outcome) ? charged(job, kind, step, { usd, billed: false }, requestId) : job;

export const fail = (key: string, error: unknown) =>
  update(key, (job) => ({ ...job, status: "failed", error: (error as Error).message }));

export async function offline(key: string, error: unknown): Promise<boolean> {
  if (!isNetworkError(error)) return false;
  const message = error instanceof Error ? error.message : String(error);
  const cause = (error as { cause?: { code?: string } })?.cause?.code;
  console.warn(`[video] offline, will retry: ${message}${cause ? ` (${cause})` : ""}`);
  await update(key, (j) => wentOffline(j, message, Date.now()));
  return true;
}

export async function online(key: string) {
  providerReachedAtMs = Date.now();
  if (jobs.get(key)?.offline) await update(key, backOnline);
}

export async function seriesModelsOf(key: string) {
  const job = jobs.get(key);
  if (!job || job.modelsKept) return undefined;
  const series = (await getWorkspace()).series.find((s) => s.id === job.seriesId);
  return series ? seriesPickedModels(series) : undefined;
}

export async function keptModels(key: string): Promise<VideoJob | null> {
  const picked = await seriesModelsOf(key);
  return update(key, (j) => keepModels(j, picked));
}

async function stillUncertain(key: string, step: JobStep, mark: string): Promise<boolean> {
  let verdict: Awaited<ReturnType<typeof attemptVerdict>>;
  try {
    verdict = await attemptVerdict(mark);
  } catch (error) {
    if (!(await offline(key, error))) holdStep(key, step);
    return true;
  }
  await online(key);
  if (verdict.state === "accepted") {
    console.log(`[video] ${stepKey(step)}: found its request ${verdict.record.requestId} at fal`);
    await update(key, (j) => attachRecord(j, step, verdict.record));
    return true;
  }
  if (verdict.state === "wait") {
    holdStep(key, step);
    return true;
  }
  return false;
}

export async function heldByAnEarlierSend(key: string, step: JobStep): Promise<boolean> {
  const current = jobs.get(key);
  const mark = current && sendingOf(current, step);
  if (!mark) return false;
  if (await stillUncertain(key, step, mark)) return true;
  await update(key, (j) => (sendingOf(j, step) === mark ? withoutSending(j, step) : j));
  return true;
}

export async function markSending(key: string, step: JobStep): Promise<VideoJob | null> {
  if (await heldByAnEarlierSend(key, step)) return null;
  const picked = await seriesModelsOf(key);
  let refused = false;
  const marked = await update(key, (j) => {
    if (j.status !== "running") {
      refused = true;
      return j;
    }
    const kept = keepModels(j, picked);
    if (!mayStartSend(kept, step, underwayBesides(key, step), clipRatesNow())) {
      refused = true;
      return refusedAtCeiling(j, step);
    }
    return withSending(kept, step, randomUUID(), stepPriceUsd(kept, step, clipRatesNow()));
  });
  return refused ? null : marked;
}

export async function uncertainSubmission(
  key: string,
  step: JobStep,
  error: unknown,
): Promise<boolean> {
  if (!(error instanceof UncertainSubmission)) return false;
  console.warn(`[video] ${stepKey(step)}: not known whether fal got it (${error.message})`);
  if (!(await offline(key, error.cause))) holdStep(key, step);
  return true;
}

export async function keepSentId(step: JobStep, store: () => Promise<unknown>): Promise<boolean> {
  try {
    await store();
    return true;
  } catch (error) {
    console.warn(`[video] ${stepKey(step)}: sent, but its request id was not saved:`, error);
    return false;
  }
}

export async function afterTheDeadline(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked },
  answer: PollAnswer,
  cancel: () => Promise<CancelOutcome>,
): Promise<"watching" | Exclude<CancelOutcome, "completed"> | null> {
  const asked = cancelAskedFor(item);
  const late = pastDeadline(kind, item.submittedAt, asked?.at, Date.now(), answer);
  if (!late || !item.requestId) return null;
  if (late === "give-up") return asked?.unconfirmed ? "unknown" : "may-complete";
  if (late === "wait" && !asked?.unconfirmed) return "watching";
  const outcome = await cancel();
  if (outcome === "removed") return "removed";
  if (outcome === "completed") return "watching";
  const cancelAsked: CancelAsked = {
    requestId: item.requestId,
    at: asked?.at ?? nowIso(),
    ...(outcome === "unknown" ? { unconfirmed: true as const } : {}),
  };
  if (!asked) console.warn(`[video] ${stepKey(step)}: cancel not confirmed (${outcome}), watching`);
  await update(key, (j) => withCancelAsked(j, step, cancelAsked));
  return "watching";
}

const overdue = (
  kind: RequestKind,
  item: { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked },
) => pastDeadline(kind, item.submittedAt, cancelAskedFor(item)?.at, Date.now(), "pending") !== null;

type PolledItem = { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked };

export async function pollAnswer(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: PolledItem,
  poll: () => Promise<StepPoll>,
): Promise<StepPoll | null> {
  let result: StepPoll;
  try {
    result = await poll();
  } catch (error) {
    if (await pollFailedInTime(key, step, kind, item, error)) return null;
    return { state: "pending" };
  }
  pollTroubles.delete(`${key}|${stepKey(step)}`);
  await online(key);
  return result;
}

async function pollFailedInTime(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: PolledItem,
  error: unknown,
): Promise<boolean> {
  if (!item.requestId) return true;
  if (answeredByTheServer(error)) providerReachedAtMs = Date.now();
  const verdict = pollTroubleVerdict(error, {
    overdue: overdue(kind, item),
    providerReachedAtMs,
    nowMs: Date.now(),
  });
  switch (verdict) {
    case "wait-offline":
      if (!("sound" in step)) await offline(key, error);
      return true;
    case "poll-later":
      pollLater(key, step, error);
      return true;
    case "local-failure":
      if ("sound" in step) await soundPollThrew(key, step.sound, item.requestId, error);
      else await localPollFailed(key, step, item.requestId, error);
      return true;
    case "deadline":
      if (isNetworkError(error)) pollLater(key, step, error);
      console.warn(`[video] ${stepKey(step)}: poll failed past its deadline:`, error);
      return false;
  }
}

function pollLater(key: string, step: JobStep, error: unknown) {
  const busyKey = `${key}|${stepKey(step)}`;
  const tries = (pollTroubles.get(busyKey) ?? 0) + 1;
  pollTroubles.set(busyKey, tries);
  actionsHeldUntil.set(busyKey, Date.now() + retryDelayMs(tries));
  const message = error instanceof Error ? error.message : String(error);
  console.warn(
    `[video] ${stepKey(step)}: poll failed ${tries} in a row, polls again later: ${message}`,
  );
}

export async function sentAgainAfterBusyAnswer(
  key: string,
  step: JobStep,
  requestId: string | undefined,
  failed: { message: string; busy?: true },
): Promise<boolean> {
  const current = jobs.get(key);
  if (!failed.busy || !current || !requestId) return false;
  if (!sentAgainAfterBusy(current, step, requestId, failed.message, Date.now())) return false;
  console.warn(
    `[video] ${stepKey(step)}: the service failed the request, sends again: ${failed.message}`,
  );
  await update(key, (j) => sentAgainAfterBusy(j, step, requestId, failed.message, Date.now()) ?? j);
  return true;
}

async function localPollFailed(key: string, step: JobStep, requestId: string, error: unknown) {
  console.warn("[video] poll:", error);
  const message = (error as Error).message || String(error);
  await update(key, (j) =>
    localWorkFailed(withRedoMaybeBilled(j, step, requestId, nowIso()), step, requestId, message),
  );
}

export async function keptResultFailed(
  key: string,
  step: JobStep,
  requestId: string,
  error: unknown,
) {
  if (await offline(key, error)) return;
  await keptResultFailedOffNetwork(key, step, requestId, error);
}

export async function keptResultFailedOffNetwork(
  key: string,
  step: JobStep,
  requestId: string,
  error: unknown,
) {
  if (resultLinkGone((error as { status?: unknown }).status)) {
    await update(key, (j) => stepGaveUp(j, step, resultFailure(error)));
    return;
  }
  console.warn("[video] work on a paid result:", error);
  await update(key, (j) => localWorkFailed(j, step, requestId, resultFailure(error)));
}

function resultFailure(error: unknown): string {
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number") return downloadFailedMessage(status);
  return unreadableResultMessage((error as Error).message || String(error));
}

export function stillQueuedToSend(key: string, index: number) {
  const latest = jobs.get(key);
  return latest?.status === "running" && latest.shots[index]?.state === "queued";
}

async function writtenWhole(file: string, write: (partial: string) => Promise<unknown>) {
  const partial = join(dirname(file), `.${randomUUID()}-${basename(file)}`);
  try {
    await write(partial);
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

const voiceSampleCut = (job: VideoJob, file: string, seconds: number) =>
  join(jobDir(job), `voice-${basename(file, extname(file))}-${seconds}s.mp3`);

export async function voiceSampleFor(
  job: VideoJob,
  model: VideoModel,
  sample: string,
): Promise<string | null> {
  const { min, max } = speechSide(model).voiceSec;
  const seconds = await probeSeconds(sample);
  if (seconds + 1e-3 < min) return null;
  if (seconds <= max) return sample;
  const cut = voiceSampleCut(job, sample, max);
  if (!(await fileExists(cut)))
    await writtenWhole(cut, (partial) => audioPart(sample, max, partial));
  return cut;
}

async function soundPollThrew(key: string, id: string, requestId: string, error: unknown) {
  console.warn("[video] sound poll:", error);
  await update(key, (j) =>
    localWorkFailed(j, { sound: id }, requestId, (error as Error).message || String(error)),
  );
}
