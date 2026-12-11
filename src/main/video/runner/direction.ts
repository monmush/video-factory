import { mayKeepOverBudget } from "../../../shared/cost/budget-batch";
import {
  ceilingWait,
  continuedPastCeiling,
  heldBeforeGoingOn,
  stoppedAtCeiling,
} from "../../../shared/cost/ceiling";
import { tighterLimits } from "../../../shared/cost/director-limits";
import { stagedToMake } from "../../../shared/cost/estimate";
import { type DirectionEntry, setDirection } from "../../../shared/direction";
import { videoUntouched } from "../../../shared/edit-in-place";
import type { TurnChange } from "../../../shared/ipc";
import {
  type OutdatedReason,
  outdatedReasons,
  type StagingStatus,
  stagingStatus,
} from "../../../shared/staging-status";
import { fieldState } from "../../../shared/turn-changes";
import { type AtCeiling, modelsOf, type VideoJob } from "../../../shared/video-job";
import { assertRoomFor } from "../../disk-space";
import { recordTurnChange } from "../../turn-record";
import { boardNow, ensureLoaded } from "./loading";
import {
  askToStage,
  createJob,
  fitAsked,
  freeToReplace,
  noteOverBudget,
  seriesBudgetOf,
} from "./staging";
import { clipRatesNow, jobKey, jobs, keyOf, nowIso, stagings } from "./state";
import { update } from "./store";

export async function fitBudget(
  sessionId: string,
  scriptIds: readonly string[],
  shortened: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  await ensureLoaded();
  const budget = await seriesBudgetOf(sessionId);
  if (!budget) throw new Error("Series chưa có ngân sách");
  const toFit = scriptIds.filter((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    if (!stagedToMake(job) || !videoUntouched(job)) return false;
    fitAsked.set(
      jobKey(job),
      shortened.has(scriptId)
        ? {}
        : { budgetLimits: tighterLimits(job, modelsOf(job), budget.usd, clipRatesNow()) },
    );
    return true;
  });
  await askToStage(sessionId, toFit, true);
  return toFit;
}

export async function noteOverBudgetInSeries(seriesId: string): Promise<void> {
  await ensureLoaded();
  for (const job of [...jobs.values()]) {
    if (job.seriesId === seriesId) await noteOverBudget(jobKey(job), "budget-changed");
  }
}

export async function untouchedStaged(sessionId: string, scriptIds: readonly string[]) {
  await ensureLoaded();
  return scriptIds.filter((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    return stagedToMake(job) && videoUntouched(job);
  });
}

export async function keepOverBudget(sessionId: string, scriptId: string): Promise<boolean> {
  await ensureLoaded();
  let kept = false;
  await update(keyOf(sessionId, scriptId), (job) => {
    if (!mayKeepOverBudget(job)) return job;
    kept = true;
    return { ...job, keptOverBudget: true };
  });
  return kept;
}

const SHOWN_PRICE_ROUNDING_USD = 0.005;

export async function continueAtCeiling(
  sessionId: string,
  scriptId: string,
  shownUsd: number,
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const held = holdAsShown(jobs.get(key), shownUsd);
  await assertRoomFor(1);
  const resumed = await update(key, (job) => {
    if (holdAsShown(job, shownUsd).at !== held.at) throw new Error(PRICE_CHANGED);
    return continuedPastCeiling(heldBeforeGoingOn(job, clipRatesNow()), nowIso());
  });
  if (!resumed) throw new Error(NOT_HELD);
  return null;
}

const NOT_HELD = "Video này không chờ thêm tiền";

const PRICE_CHANGED = "Giá đã đổi, xem giá mới rồi giữ lại";

function holdAsShown(job: VideoJob | undefined, shownUsd: number): AtCeiling {
  const held = job && ceilingWait(job, clipRatesNow());
  if (!held) throw new Error(NOT_HELD);
  if (held.neededUsd > shownUsd + SHOWN_PRICE_ROUNDING_USD) throw new Error(PRICE_CHANGED);
  return held;
}

export async function stopAtCeiling(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await update(keyOf(sessionId, scriptId), stoppedAtCeiling);
  return null;
}

export async function stagingOf(
  sessionId: string,
  scriptId: string,
): Promise<{ status: StagingStatus; reasons: OutdatedReason[] }> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  const { find, places } = await boardNow(sessionId);
  const script = find(scriptId);
  if (!script) return { status: job && !videoUntouched(job) ? "started" : "none", reasons: [] };
  return {
    status: stagingStatus(job, script, places),
    reasons: outdatedReasons(job, script, places),
  };
}

export async function assertStaged(sessionId: string, scriptIds: string[]): Promise<void> {
  for (const scriptId of scriptIds) {
    if ((await stagingOf(sessionId, scriptId)).status !== "ready") {
      throw new Error("Dàn dựng kịch bản trước khi tạo video");
    }
  }
}

export async function directionUndoable(
  change: Extract<TurnChange, { kind: "direction" }>,
): Promise<boolean> {
  await ensureLoaded();
  const job = jobs.get(keyOf(change.sessionId, change.scriptId));
  const state = fieldState(change, job?.direction ?? null);
  if (state === "as-before") return true;
  return state === "as-left" && Boolean(job) && videoUntouched(job as VideoJob);
}

export async function undoDirection(
  change: Extract<TurnChange, { kind: "direction" }>,
): Promise<boolean> {
  if (!(await directionUndoable(change))) return false;
  const { sessionId, scriptId } = change;
  const key = keyOf(sessionId, scriptId);
  if (fieldState(change, jobs.get(key)?.direction ?? null) === "as-before") return true;
  stagings.get(key)?.abort();
  await update(key, (j) => {
    if (!videoUntouched(j)) return j;
    const { direction: _, ...rest } = j;
    return change.before ? { ...rest, direction: change.before as DirectionEntry[] } : rest;
  });
  await askToStage(sessionId, [scriptId]);
  return true;
}

export async function direct(
  sessionId: string,
  scriptId: string,
  change: { words?: string; want: string; at?: string },
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current && !videoUntouched(current)) throw new Error("Video đã bắt đầu tạo");
  const noteWish = (before: DirectionEntry[] | undefined, after: DirectionEntry[]) =>
    recordTurnChange({ kind: "direction", sessionId, scriptId, before: before ?? null, after });
  if (!current) {
    const direction = setDirection(undefined, change, nowIso());
    await createJob(sessionId, scriptId, true, "idle", direction, freeToReplace);
    noteWish(undefined, direction);
    return null;
  }
  stagings.get(key)?.abort();
  await update(key, (job) => {
    if (!videoUntouched(job)) return job;
    const direction = setDirection(job.direction, change, nowIso());
    noteWish(job.direction, direction);
    return { ...job, direction };
  });
  return null;
}
