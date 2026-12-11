import { jobRemoved } from "../../../shared/activity";
import { stepPriceUsd, stoppedAtCeiling } from "../../../shared/cost/ceiling";
import {
  makingVideo,
  type SentRequest,
  sentRequestOf,
  stepKey,
  stepsOut,
} from "../../../shared/paid-work";
import { type JobStep, requestWithdrawn, stopJob, type VideoJob } from "../../../shared/video-job";
import { voiceOf } from "../../../shared/voice-step";
import { swapping } from "../../../shared/voice-swap";
import { record } from "../../activity";
import { type Canceller, falCancel, falCancelUnlessStarted } from "../../fal";
import { type CancelOutcome, mayStillBeBilled } from "../../fal-queue";
import { logUsage } from "../../usage";
import { cancelVoice } from "../../voice-maker";
import { soundMaker } from "../sounds";
import { cancelSegment, cancelSwap } from "../speech";
import { cancelFrame, cancelShot } from "../steps";
import { ensureLoaded } from "./loading";
import { noticeMaking } from "./notices";
import { occupyWhenFree } from "./slots";
import {
  abandoned,
  clipRatesNow,
  jobKey,
  jobs,
  keyOf,
  nowIso,
  settledWithin,
  stagings,
  writes,
} from "./state";
import { update } from "./store";

async function stopAtOnce(key: string): Promise<void> {
  await update(key, (job) => stopJob(job, nowIso()));
  void withdrawAll(key, { cancel: falCancelUnlessStarted });
}

export async function stop(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await stopAtOnce(keyOf(sessionId, scriptId));
  return null;
}

export async function stopAll(sessionId: string): Promise<null> {
  await ensureLoaded();
  const making = [...jobs.values()].filter(
    (job) => job.sessionId === sessionId && makingVideo(job),
  );
  await Promise.all(making.map((job) => stopAtOnce(jobKey(job))));
  const waiting = [...jobs.values()].filter((job) => job.sessionId === sessionId && job.atCeiling);
  for (const job of waiting) await update(jobKey(job), stoppedAtCeiling);
  return null;
}

type WithdrawOutcome = (job: VideoJob, request: SentRequest, outcome: CancelOutcome) => unknown;

const currentJob = (key: string) => jobs.get(key) ?? abandoned.get(key);

function cancelSent(job: VideoJob, step: JobStep, cancel: Canceller): Promise<CancelOutcome> {
  const nothingSent = Promise.resolve<CancelOutcome>("removed");
  if ("frame" in step) {
    const frame = job.frames.find((f) => f.id === step.frame);
    return frame ? cancelFrame(job, frame, cancel) : nothingSent;
  }
  if ("shot" in step) {
    const shot = job.shots.find((s) => s.index === step.shot);
    return shot ? cancelShot(job, shot, cancel) : nothingSent;
  }
  if ("segment" in step) {
    const segment = job.segments?.find((s) => s.id === step.segment);
    return segment ? cancelSegment(segment, cancel) : nothingSent;
  }
  if ("swap" in step) {
    const segment = job.segments?.find((s) => s.id === step.swap);
    return segment && swapping(segment) ? cancelSwap(segment, cancel) : nothingSent;
  }
  if ("voice" in step) {
    const voice = voiceOf(job, step.voice);
    return voice ? cancelVoice(voice, cancel) : nothingSent;
  }
  const sound = job.sounds?.find((s) => s.id === step.sound);
  return sound ? soundMaker(job).cancel(job, sound, cancel) : nothingSent;
}

interface Withdrawal {
  cancel: Canceller;
  onOutcome?: WithdrawOutcome;
}

function withdraw(key: string, step: JobStep, { cancel, onOutcome }: Withdrawal): Promise<void> {
  return occupyWhenFree(`${key}|${stepKey(step)}`, async () => {
    const job = currentJob(key);
    const request = job && !makingVideo(job) ? sentRequestOf(job, step) : null;
    if (!job || !request) return;
    const outcome = await cancelSent(job, step, cancel);
    if (outcome === "removed") {
      await update(key, (j) => requestWithdrawn(j, step, request.requestId));
    }
    await onOutcome?.(job, request, outcome);
  });
}

async function withdrawAll(key: string, withdrawal: Withdrawal): Promise<void> {
  const job = currentJob(key);
  const results = await Promise.allSettled(
    (job ? stepsOut(job) : []).map((step) => withdraw(key, step, withdrawal)),
  );
  for (const result of results) {
    if (result.status === "rejected") console.warn("[video] withdraw:", result.reason);
  }
}

async function logAbandoned(job: VideoJob, request: SentRequest, outcome: CancelOutcome) {
  if (!mayStillBeBilled(outcome)) return;
  await logUsage({
    provider: "fal",
    purpose: "video-abandoned",
    requestId: request.requestId,
    cost: stepPriceUsd(job, request.step, clipRatesNow()),
    costIsEstimate: true,
    abandoned: true,
    sessionId: job.sessionId,
    scriptId: job.scriptId,
  });
}

const ABANDON_WAIT_MS = 4000;

export async function abandonSessions(sessionIds: readonly string[]): Promise<void> {
  await ensureLoaded();
  const keys = [...jobs]
    .filter(([, job]) => sessionIds.includes(job.sessionId))
    .map(([key]) => key);
  for (const key of keys) {
    stagings.get(key)?.abort();
    await update(key, (job) => stopJob(job, nowIso()));
  }
  const withdrawals = keys.map((key) =>
    withdrawAll(key, { cancel: falCancel, onOutcome: logAbandoned }),
  );
  const deadline = Date.now() + ABANDON_WAIT_MS;
  await settledWithin(ABANDON_WAIT_MS, withdrawals);
  for (const key of keys) {
    const job = jobs.get(key);
    if (job) {
      abandoned.set(key, job);
      record(jobRemoved(job));
    }
    jobs.delete(key);
  }
  await settledWithin(
    Math.max(0, deadline - Date.now()),
    keys.map((key) => writes.get(key)),
  );
  for (const key of keys) writes.delete(key);
  noticeMaking();
  void Promise.allSettled(withdrawals).then(() => {
    for (const key of keys) abandoned.delete(key);
  });
}
