import { seriesPickedModels } from "../../../shared/cost/budget";
import { overBudgetRefusal } from "../../../shared/cost/budget-batch";
import { type BudgetStart, startUnderBudget } from "../../../shared/cost/budget-start";
import { stagedToMake, withFirstPass } from "../../../shared/cost/estimate";
import { MODELS_KEPT, modelsOpen, unstarted, videoUntouched } from "../../../shared/edit-in-place";
import type { Asset, Script, Series, Workspace } from "../../../shared/ipc";
import { currentModelId, isModelKind, type ModelKind } from "../../../shared/models";
import { committedIds, voiceNotReadText } from "../../../shared/ready-check";
import { refusedLineRefusal, refusedLines } from "../../../shared/refused-words";
import {
  PLACE_GONE,
  placeNeededButGone,
  type SeriesPlaces,
  seriesPlaces,
} from "../../../shared/series-place";
import { makeableNow, readyToMake } from "../../../shared/staging-status";
import { MADE_THE_OLD_WAY } from "../../../shared/video-fix";
import {
  followSeriesModels,
  type JobFrame,
  narratorWhoCannotRead,
  onlyRefusedLinesLeft,
  resumeJob,
  retryNetworkNow,
  runThrough,
  type VideoJob,
  withOwnModel,
  withVoicesChosen,
} from "../../../shared/video-job";
import { assertRoomFor } from "../../disk-space";
import { afterPendingChanges, getWorkspace } from "../../store";
import { availabilityIn } from "../material-staging";
import { boardNow, committedOrThrow, ensureLoaded } from "./loading";
import { seriesModelsOf } from "./plumbing";
import { createJob } from "./staging";
import { assets, clipRatesNow, jobKey, jobs, keyOf, nowIso } from "./state";
import { update } from "./store";
import { voiceChoicesOf } from "./voices";

const stagedNotStarted = (job: VideoJob) => Boolean(job.plan) && unstarted(job);

export async function followMaterial(seriesId: string): Promise<void> {
  const available = await availabilityIn(seriesId);
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || !stagedNotStarted(job) || available(job) === job) continue;
    await update(jobKey(job), (j) => (stagedNotStarted(j) ? available(j) : j));
  }
}

export async function setFreshPicture(
  sessionId: string,
  scriptId: string,
  frameId: string,
  fresh: boolean,
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const job = jobs.get(key);
  if (!job || !stagedNotStarted(job)) throw new Error("Video đã bắt đầu tạo");
  if (!job.frames.some((f) => f.id === frameId && f.material)) {
    throw new Error("Không tìm thấy khung hình này");
  }
  const available = await availabilityIn(job.seriesId);
  await update(key, (j) =>
    stagedNotStarted(j)
      ? available({
          ...j,
          frames: j.frames.map((f) => (f.id === frameId ? freshOrNot(f, fresh) : f)),
        })
      : j,
  );
  return null;
}

function freshOrNot(frame: JobFrame, fresh: boolean): JobFrame {
  if (fresh) return { ...frame, fresh: true };
  const { fresh: _, ...rest } = frame;
  return rest;
}

const STAGING_BEHIND = "Dàn dựng chưa theo thay đổi mới";

const NOT_STAGED = "Chưa dàn dựng";

const WAITS_AT_CEILING = "Video đang chờ ở trần ngân sách: chọn Tiếp tục hoặc Dừng";

function assertStagedToMake(
  job: VideoJob | undefined,
  script: Script | undefined,
  places: SeriesPlaces,
) {
  if (job?.dubbed) throw new Error(MADE_THE_OLD_WAY);
  if (job && !videoUntouched(job)) return;
  if (!stagedToMake(job) || !script) throw new Error(NOT_STAGED);
  if (!readyToMake(job, script, places)) throw new Error(STAGING_BEHIND);
}

export async function start(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await committedOrThrow(sessionId, scriptId);
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current?.planning) throw new Error("Đang lên dàn dựng");
  if (current?.offline && (current.status === "running" || current.status === "waiting")) {
    await update(key, (job) => retryNetworkNow(job, Date.now()));
    return null;
  }
  assertNotOnlyRefusedLines(current);
  const { find, series, places } = await boardNow(sessionId);
  const script = find(scriptId);
  assertStagedToMake(current, script, places);
  assertWithinBudget(current, series);
  if (current?.atCeiling) throw new Error(WAITS_AT_CEILING);
  if (current?.status !== "running" && current?.status !== "waiting") await assertRoomFor(1);
  const available = current ? await availabilityIn(current.seriesId) : (j: VideoJob) => j;
  const all = await assets();
  if (current && !videoUntouched(current) && placeNeededButGone(current, all)) {
    throw new Error(PLACE_GONE);
  }
  const voiced = current ? await voiceChoicesOf(current, all) : [];
  if (current) {
    const unread = narrationUnreadText(withVoicesChosen(available(current), voiced), all);
    if (unread) throw new Error(unread);
  }
  let overBudget = null as VideoJob | null;
  const behind = await inCurrentPlace(sessionId, async (placeNow) => {
    let refused = false;
    await update(key, (job) => {
      if (videoUntouched(job) && !(script && readyToMake(job, script, placeNow))) {
        refused = true;
        return job;
      }
      const priced = withVoicesChosen(available(job), voiced);
      const decision = spendingStarts(priced, series, nowIso());
      if (decision.kind === "over-budget") {
        overBudget = priced;
        return job;
      }
      if (decision.kind === "held") return decision.job;
      return resumeJob(decision.job, nowIso());
    });
    return refused;
  });
  if (behind) throw new Error(STAGING_BEHIND);
  if (overBudget && series?.budget) throw overBudgetError(overBudget, series, series.budget.usd);
  return null;
}

const overBudgetError = (job: VideoJob, series: Series, budgetUsd: number) =>
  new Error(
    overBudgetRefusal(
      followSeriesModels(job, seriesPickedModels(series)),
      budgetUsd,
      clipRatesNow(),
    ),
  );

function assertWithinBudget(job: VideoJob | undefined, series: Series | undefined) {
  if (!job || !series?.budget) return;
  if (spendingStarts(job, series, nowIso()).kind !== "over-budget") return;
  throw overBudgetError(job, series, series.budget.usd);
}

function assertNotOnlyRefusedLines(job: VideoJob | undefined) {
  const refused = job && onlyRefusedLinesLeft(job) ? refusedLines(job)[0] : undefined;
  if (refused) throw new Error(refusedLineRefusal(refused));
}

const seriesPlaceIn = (ws: Workspace, sessionId: string) =>
  seriesPlaces(
    ws.series.find((s) => s.id === ws.sessions.find((x) => x.id === sessionId)?.seriesId),
    ws.assets,
  );

const inCurrentPlace = <T>(sessionId: string, work: (places: SeriesPlaces) => Promise<T>) =>
  afterPendingChanges((ws) => work(seriesPlaceIn(ws, sessionId)));

function narrationUnreadText(job: VideoJob, all: readonly Asset[]): string | null {
  const id = narratorWhoCannotRead(job);
  return id ? voiceNotReadText(all.find((a) => a.id === id)?.name ?? "?") : null;
}

function spendingStarts(job: VideoJob, series: Series | undefined, now: string): BudgetStart {
  const ready = followSeriesModels(job, series ? seriesPickedModels(series) : undefined);
  const rates = clipRatesNow();
  const first = ready.status === "idle" ? withFirstPass(ready, now, rates) : ready;
  return startUnderBudget(first, series?.budget?.usd, rates);
}

export async function followModels(seriesId: string): Promise<void> {
  await ensureLoaded();
  const series = (await getWorkspace()).series.find((s) => s.id === seriesId);
  const picked = series ? seriesPickedModels(series) : undefined;
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || followSeriesModels(job, picked) === job) continue;
    await update(jobKey(job), (j) => followSeriesModels(j, picked));
  }
}

export async function pickModel(
  sessionId: string,
  scriptId: string,
  kind: ModelKind,
  id: string | null,
): Promise<null> {
  if (!isModelKind(kind)) throw new Error("Unknown model kind");
  const chosen = id === null ? null : currentModelId(kind, id);
  if (chosen === undefined) throw new Error("Không tìm thấy mô hình này");
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current && !modelsOpen(current)) throw new Error(MODELS_KEPT);
  if (!current) await createJob(sessionId, scriptId, true, "idle");
  const picked = await seriesModelsOf(key);
  await update(key, (job) => (modelsOpen(job) ? withOwnModel(job, kind, chosen, picked) : job));
  return null;
}

export async function runAll(sessionId: string, only?: readonly string[]): Promise<null> {
  await ensureLoaded();
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  const { board, series, find, places } = await boardNow(sessionId);
  const available = await availabilityIn(session.seriesId);
  const all = await assets();
  const toMake = (scriptId: string, job: VideoJob | undefined, placeNow: SeriesPlaces) => {
    const script = find(scriptId);
    return Boolean(
      job &&
        script &&
        !job.atCeiling &&
        makeableNow(job, script, placeNow, all) &&
        spendingStarts(job, series, nowIso()).kind === "go",
    );
  };
  const committed = committedIds(session, board.scripts).filter(
    (scriptId) => !only || only.includes(scriptId),
  );
  const placeLost = committed.some((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    const script = find(scriptId);
    return Boolean(
      job && script && readyToMake(job, script, places) && placeNeededButGone(job, all),
    );
  });
  const starting = committed.filter((scriptId) =>
    toMake(scriptId, jobs.get(keyOf(sessionId, scriptId)), places),
  );
  if (starting.length) await assertRoomFor(starting.length);
  const refusals = new Set<string>(placeLost ? [PLACE_GONE] : []);
  for (const scriptId of starting) {
    const key = keyOf(sessionId, scriptId);
    const current = jobs.get(key);
    if (!current || !toMake(scriptId, current, places)) continue;
    const voiced = await voiceChoicesOf(current, all);
    const refused = narrationUnreadText(withVoicesChosen(available(current), voiced), all);
    if (refused) {
      refusals.add(refused);
      continue;
    }
    await inCurrentPlace(sessionId, (placeNow) =>
      update(key, (job) => {
        if (!toMake(scriptId, job, placeNow)) return job;
        const decision = spendingStarts(withVoicesChosen(available(job), voiced), series, nowIso());
        return decision.kind === "go" ? runThrough(decision.job, nowIso()) : job;
      }),
    );
  }
  if (refusals.size) throw new Error([...refusals].join(". "));
  return null;
}
