import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { jobEvents } from "../../../shared/activity";
import { copyCarries, stagingCarriesAsIs } from "../../../shared/copy-job";
import { seriesPickedModels } from "../../../shared/cost/budget";
import { priceWithSpentUsd, waitsForBudgetChoice } from "../../../shared/cost/budget-batch";
import { anchoredDirection, type DirectionEntry, sameSpokenLines } from "../../../shared/direction";
import { failedUnpaid, unstarted } from "../../../shared/edit-in-place";
import { isSpeakerUnseen } from "../../../shared/formats";
import type { Script } from "../../../shared/ipc";
import { ownOrSeriesModels, type SeriesModels } from "../../../shared/models";
import { paceFor, scriptTargetSec } from "../../../shared/pace";
import { committedIds, NOT_COMMITTED } from "../../../shared/ready-check";
import { basisInPlace, type RestageBasis } from "../../../shared/restage";
import { rewordedFrom } from "../../../shared/reworded";
import { seriesTargetSec } from "../../../shared/series-guide";
import {
  hasPlace,
  NO_PLACE,
  placeFits,
  type SeriesPlaces,
  seriesPlaces,
  stagedWithoutPlace,
} from "../../../shared/series-place";
import { stageable, stagingStatus, wishesChanged } from "../../../shared/staging-status";
import {
  type DirectorLimits,
  modelsOf,
  newJob,
  spokenLines,
  type VideoJob,
} from "../../../shared/video-job";
import { record, recordDerived } from "../../activity";
import { asOutsideWork, asOwnerWork, isOutsideWork } from "../../agent/outside-work";
import { getBoard } from "../../board";
import { shareFile } from "../../share-file";
import { getWorkspace } from "../../store";
import { onLatest, unchangedSince } from "../latest";
import { readLook } from "../look";
import { groupAsks, joinAsks, type StagingAsk, StagingWaits } from "../staging-waits";
import { boardNow, ensureLoaded } from "./loading";
import { noticeMaking } from "./notices";
import { withPlacePicture } from "./pictures";
import { restageBasis, syncScripts } from "./script-follow";
import { runPlan, settleStaged } from "./staging-run";
import { assets, clipRatesNow, jobDir, jobKey, jobs, keyOf, nowIso, stagings } from "./state";
import { emit, save, update } from "./store";
import { followVoicesOf } from "./voices";

interface StagingHold {
  holders: number;
  asked: Map<string, StagingAsk>;
}

const stagingHolds = new Map<string, StagingHold>();

const askedNow = (again: boolean): StagingAsk => ({ again, outside: isOutsideWork() });

function stageAs(sessionId: string, scriptIds: string[], ask: StagingAsk): Promise<null> {
  const run = () => stage(sessionId, scriptIds, ask.again);
  return ask.outside ? asOutsideWork(run) : asOwnerWork(run);
}

export function holdStaging(sessionId: string): () => void {
  const hold = stagingHolds.get(sessionId) ?? { holders: 0, asked: new Map() };
  hold.holders += 1;
  stagingHolds.set(sessionId, hold);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hold.holders -= 1;
    if (hold.holders > 0) return;
    stagingHolds.delete(sessionId);
    for (const { ids, ask } of groupAsks(hold.asked)) {
      void stageAs(sessionId, ids, ask).catch(logStaging);
    }
  };
}

export async function assertHasPlace(sessionId: string): Promise<void> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  if (!hasPlace(series, ws.assets)) throw new Error(NO_PLACE);
}

export async function askToStage(
  sessionId: string,
  scriptIds: string[],
  again = false,
): Promise<void> {
  if (scriptIds.length) await assertHasPlace(sessionId);
  const hold = stagingHolds.get(sessionId);
  if (!hold) {
    await stage(sessionId, scriptIds, again);
    return;
  }
  for (const id of scriptIds) hold.asked.set(id, joinAsks(hold.asked.get(id), askedNow(again)));
}

const logStaging = (error: unknown) =>
  console.warn("[video] staging:", error instanceof Error ? error.message : String(error));

export async function createJob(
  sessionId: string,
  scriptId: string,
  test = false,
  status?: "idle",
  direction?: DirectionEntry[],
  replaces: (current: VideoJob | undefined) => boolean = (current) => !current,
  carried: Pick<
    VideoJob,
    "restageFrom" | "rewordedFrom" | "ownModels" | "budgetLimits" | "fitToBudget"
  > = {},
): Promise<VideoJob> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  const board = await getBoard(sessionId);
  const script = board.scripts.find((s) => s.id === scriptId && !s.deletedAt);
  if (!committedIds(session, board.scripts).includes(scriptId)) {
    if (status !== "idle") throw new Error(NOT_COMMITTED);
    if (script && script.status !== "ready") {
      throw new Error("Kịch bản đang được viết, thử lại sau");
    }
  }
  if (!script) throw new Error("Không tìm thấy kịch bản");
  const series = ws.series.find((s) => s.id === session.seriesId);
  const ownModels = carried.ownModels ?? jobs.get(keyOf(sessionId, scriptId))?.ownModels;
  const places = seriesPlaces(series, ws.assets);
  const restageFrom = basisInPlace(carried.restageFrom, places);
  const kept = keptPlace(places, restageFrom, jobs.get(keyOf(sessionId, scriptId)));
  const placeId = kept ?? places.reference;
  const job = newJob({
    sessionId,
    seriesId: session.seriesId,
    scriptId,
    title: script.title,
    lines: script.lines,
    pace: paceFor(
      spokenLines(script.lines),
      scriptTargetSec(script, seriesTargetSec(series ?? {})),
    ),
    useEnvironment: placeId !== null,
    placeId: placeId ?? undefined,
    models: ownOrSeriesModels(series ? seriesPickedModels(series) : undefined, ownModels),
    speechReadOnly: isSpeakerUnseen(series?.format),
    now: nowIso(),
  });
  if (ownModels) job.ownModels = ownModels;
  if (kept) job.placeChosen = true;
  if (job.lines.length === 0) throw new Error("Kịch bản không có lời thoại");
  if (status) job.status = status;
  job.productIds = [...script.productIds];
  if (direction?.length) job.direction = direction;
  if (restageFrom) job.restageFrom = restageFrom;
  if (carried.rewordedFrom) job.rewordedFrom = carried.rewordedFrom;
  if (carried.budgetLimits) job.budgetLimits = carried.budgetLimits;
  if (carried.fitToBudget) job.fitToBudget = true;
  if (test && !(await readLook(job.seriesId))) job.pause = true;
  await mkdir(jobDir(job), { recursive: true });
  const key = jobKey(job);
  const current = jobs.get(key);
  if (!replaces(current)) throw new JobInUse();
  if (current?.oldFiles) {
    job.oldFiles = true;
    job.rev = current.rev;
  }
  jobs.set(key, job);
  recordDerived(() => jobEvents(current ?? null, job));
  await save(key, job);
  emit(job);
  return job;
}

function keptPlace(
  places: SeriesPlaces,
  basis: RestageBasis | undefined,
  current: VideoJob | undefined,
): string | undefined {
  if (!places.pool) return undefined;
  if (basis) return basis.placeId;
  return current?.placeChosen && current.useEnvironment && placeFits(current.placeId, places)
    ? current.placeId
    : undefined;
}

class JobInUse extends Error {
  constructor() {
    super("Video đã bắt đầu tạo");
  }
}

export const freeToReplace = (current: VideoJob | undefined) =>
  !current || unstarted(current) || failedUnpaid(current);

export async function carryToCopy(
  sessionId: string,
  sourceId: string,
  copyId: string,
  ownModels?: SeriesModels,
): Promise<void> {
  await ensureLoaded();
  const { find, places } = await boardNow(sessionId);
  const copy = find(copyId);
  const source = jobs.get(keyOf(sessionId, sourceId));
  if (!copy) return;
  const basis =
    source?.plan && !source.planning && places.reference !== null
      ? await restageBasis(source, copy, places)
      : undefined;
  const carried = copyCarries(source, copy.lines, basis, ownModels);
  if (!carried) return;
  const made = await createJob(sessionId, copyId, true, "idle", carried.direction, freeToReplace, {
    restageFrom: carried.restageFrom,
    ownModels: carried.ownModels,
  });
  const key = keyOf(sessionId, copyId);
  if (ownModels) {
    if (made.restageFrom) await beginStaging(key);
    return;
  }
  if (source && stagingCarriesAsIs(source, copy, places, modelsOf(made))) {
    await carryStaging(key, made, source);
  }
}

async function carryStaging(key: string, copy: VideoJob, source: VideoJob): Promise<void> {
  if (!source.plan) return;
  await shareIfThere(join(jobDir(source), "shot-list.json"), join(jobDir(copy), "shot-list.json"));
  const all = await assets();
  await update(key, (j) =>
    j.createdAt === copy.createdAt && source.placeId
      ? withPlacePicture({ ...j, placeId: source.placeId, placeChosen: true }, all)
      : j,
  );
  await settleStaged(key, copy, source.plan, source.live);
  await followVoicesOf(key, await assets());
  await noteOverBudget(key, "after-staging");
  tellStagingSettled(copy.sessionId);
}

async function shareIfThere(from: string, to: string): Promise<void> {
  try {
    await shareFile(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

const stagingWaits = new StagingWaits();

const stagingSettledListeners = new Set<(sessionId: string) => void>();

export function onStagingSettled(listener: (sessionId: string) => void): () => void {
  stagingSettledListeners.add(listener);
  return () => stagingSettledListeners.delete(listener);
}

function tellStagingSettled(sessionId: string) {
  for (const listener of stagingSettledListeners) listener(sessionId);
}

function stageWhatWaited(key: string, sessionId: string, scriptId: string) {
  if (stagings.has(key) || preparing.has(key)) return;
  const waited = stagingWaits.take(key);
  if (waited) void stageAs(sessionId, [scriptId], waited).catch(logStaging);
}

const preparing = new Set<string>();

export function stagingInFlight(sessionId: string, scriptId: string): boolean {
  const key = keyOf(sessionId, scriptId);
  return (
    stagings.has(key) ||
    preparing.has(key) ||
    stagingWaits.has(key) ||
    Boolean(stagingHolds.get(sessionId)?.asked.has(scriptId))
  );
}

async function beginStaging(key: string): Promise<void> {
  const job = jobs.get(key);
  if (!job || job.plan || job.planning || job.status !== "idle" || stagings.has(key)) return;
  const staging = new AbortController();
  stagings.set(key, staging);
  let planning: VideoJob | null;
  try {
    planning = await update(key, (j) => ({ ...j, planning: true }));
  } catch (error) {
    stagings.delete(key);
    noticeMaking();
    throw error;
  }
  void finishStaging(key, planning, staging)
    .catch(logStaging)
    .finally(() => {
      stageWhatWaited(key, job.sessionId, job.scriptId);
      tellStagingSettled(job.sessionId);
    });
}

async function finishStaging(key: string, planning: VideoJob | null, staging: AbortController) {
  try {
    if (planning) await runPlan(key, planning, staging.signal);
  } finally {
    if (stagings.get(key) === staging) stagings.delete(key);
    noticeMaking();
    await update(key, (j) => {
      const { planning: _, planningSteps: __, ...rest } = j;
      return rest;
    });
  }
  if (planning) await syncScripts(planning.sessionId, (await getBoard(planning.sessionId)).scripts);
  await followVoicesOf(key, await assets());
  if (planning) await noteOverBudget(key, "after-staging");
}

export async function stage(sessionId: string, scriptIds: string[], again = false): Promise<null> {
  if (!scriptIds.length) return null;
  await ensureLoaded();
  await assertHasPlace(sessionId);
  const { find, places } = await boardNow(sessionId);
  for (const scriptId of new Set(scriptIds)) {
    const key = keyOf(sessionId, scriptId);
    const script = find(scriptId);
    if (!script) continue;
    if (preparing.has(key) || stagings.has(key)) {
      stagingWaits.ask(key, askedNow(again));
      continue;
    }
    const job = jobs.get(key);
    const status = stagingStatus(job, script, places);
    if (!stageable(script) || status === "started" || status === "staging") continue;
    if (status === "ready" && !again) continue;
    preparing.add(key);
    try {
      const fit = fitAsked.get(key);
      try {
        await onLatest(
          () => jobs.get(key),
          (seen) =>
            jobForStaging(
              sessionId,
              script,
              seen,
              stagingStatus(seen, script, places) === "ready",
              places,
              fit,
            ),
        );
      } finally {
        if (fitAsked.get(key) === fit) fitAsked.delete(key);
      }
      await beginStaging(key);
    } catch (error) {
      if (!(error instanceof JobInUse)) logStaging(error);
    } finally {
      preparing.delete(key);
      stageWhatWaited(key, sessionId, scriptId);
    }
  }
  return null;
}

async function jobForStaging(
  sessionId: string,
  script: Script,
  job: VideoJob | undefined,
  fromScratch: boolean,
  places: SeriesPlaces,
  fit: FitAsked | undefined,
) {
  const direction = anchoredDirection(job?.direction, script.lines);
  const replaces = unchangedSince(job, freeToReplace);
  const fitCarried = fit ? { fitToBudget: true as const, ...fit } : {};
  if (!job || fromScratch || stagedWithoutPlace(job)) {
    await createJob(sessionId, script.id, true, "idle", direction, replaces, fitCarried);
    return;
  }
  const restageFrom = wishesChanged(job, direction)
    ? undefined
    : await restageBasis(job, script, places);
  const wordsChanged = !sameSpokenLines(job.lines, script.lines);
  const rewordedBasis = wordsChanged
    ? rewordedFrom(job, direction)
    : job.plan
      ? undefined
      : job.rewordedFrom;
  await createJob(sessionId, script.id, true, "idle", direction, replaces, {
    restageFrom,
    rewordedFrom: rewordedBasis,
    ...fitCarried,
  });
}

interface FitAsked {
  budgetLimits?: DirectorLimits;
}

export const fitAsked = new Map<string, FitAsked>();

export async function seriesBudgetOf(sessionId: string) {
  const ws = await getWorkspace();
  const seriesId = ws.sessions.find((s) => s.id === sessionId)?.seriesId;
  return ws.series.find((s) => s.id === seriesId)?.budget ?? null;
}

export async function noteOverBudget(key: string, when: "after-staging" | "budget-changed") {
  const job = jobs.get(key);
  const budget = job ? await seriesBudgetOf(job.sessionId) : null;
  if (!job || !budget || !waitsForBudgetChoice(job, budget.usd, clipRatesNow())) return;
  if (when === "budget-changed" && job.overBudgetNotedUsd === budget.usd) return;
  await update(key, (j) => ({ ...j, overBudgetNotedUsd: budget.usd }));
  const usd = priceWithSpentUsd(job, clipRatesNow());
  record({
    name: "video-over-budget",
    sessionId: job.sessionId,
    scriptId: job.scriptId,
    seriesId: job.seriesId,
    rev: job.rev ?? 0,
    usd,
    budgetUsd: budget.usd,
  });
}

export async function stopStaging(sessionId: string, scriptId: string): Promise<null> {
  stagings.get(keyOf(sessionId, scriptId))?.abort();
  return null;
}
