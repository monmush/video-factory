import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { jobEvents } from "../../../shared/activity";
import { raisedForWorkByHand } from "../../../shared/cost/ceiling";
import { anchoredDirection } from "../../../shared/direction";
import { withPicked } from "../../../shared/download";
import { withWordDraft } from "../../../shared/line-words";
import { makingVideo } from "../../../shared/paid-work";
import { lineRefused } from "../../../shared/refused-words";
import { PLACE_GONE, placeNeededButGone } from "../../../shared/series-place";
import { pickedTempo } from "../../../shared/tempo";
import {
  applyFix,
  type FixChange,
  fixPriceUsd,
  fixScenes,
  fixScope,
  lineWordsDraftable,
  restorePrevious,
  retryPriceUsd,
  rewordsRefusedLines,
} from "../../../shared/video-fix";
import { retryShot as retryShotState, type VideoJob } from "../../../shared/video-job";
import { recordDerived } from "../../activity";
import { assertRoomFor } from "../../disk-space";
import { rewordRefusedLine } from "../line-rewording";
import { followSubtitlesOf } from "./assembly";
import { committedOrThrow, ensureLoaded, jobOf } from "./loading";
import { scriptFollowsVideo } from "./script-follow";
import { assertHasPlace, createJob, stage } from "./staging";
import {
  assets,
  clipRatesNow,
  JOB_FILE,
  jobDir,
  jobKey,
  jobs,
  keyOf,
  nowIso,
  writes,
} from "./state";
import { update } from "./store";

async function assertPlaceForFix(job: VideoJob, changes: FixChange[]) {
  if (placeNeededButGone(applyFix(job, changes, nowIso()), await assets())) {
    throw new Error(PLACE_GONE);
  }
}

export async function priceFix(sessionId: string, scriptId: string, changes: FixChange[]) {
  const job = await jobOf(sessionId, scriptId);
  await assertPlaceForFix(job, changes);
  return {
    priceUsd: fixPriceUsd(job, changes, nowIso(), clipRatesNow()),
    ...fixScope(job, changes, nowIso()),
    scenes: fixScenes(job, changes, nowIso()),
    rev: job.rev ?? 0,
  };
}

export async function fix(
  sessionId: string,
  scriptId: string,
  changes: FixChange[],
  rev?: number,
): Promise<null> {
  const job = await jobOf(sessionId, scriptId);
  await committedOrThrow(sessionId, scriptId);
  if (rev !== undefined && rev !== (job.rev ?? 0)) {
    throw new Error("Video đã thay đổi sau đề xuất này");
  }
  const run = (j: VideoJob) => {
    const rates = clipRatesNow();
    return raisedForWorkByHand(
      applyFix(j, changes, nowIso()),
      fixPriceUsd(j, changes, nowIso(), rates),
      rates,
    );
  };
  await assertPlaceForFix(job, changes);
  const reworded = rewordsRefusedLines(job, changes);
  if (reworded) await assertRoomFor(1);
  await scriptFollowsVideo(await update(keyOf(sessionId, scriptId), run), reworded);
  return null;
}

export async function draftWords(
  sessionId: string,
  scriptId: string,
  line: number,
  text: string,
): Promise<VideoJob> {
  const job = await jobOf(sessionId, scriptId);
  if (!lineWordsDraftable(job, line)) throw new Error("Chỉ đổi lời được trên video đã xong");
  const drafted = withWordDraft(job, line, text);
  if (JSON.stringify(drafted.wordDrafts) === JSON.stringify(job.wordDrafts)) return job;
  const next = await update(keyOf(sessionId, scriptId), (j) =>
    lineWordsDraftable(j, line) ? withWordDraft(j, line, text) : j,
  );
  return next ?? job;
}

export async function suggestWords(
  sessionId: string,
  scriptId: string,
  line: number,
): Promise<string | null> {
  const job = await jobOf(sessionId, scriptId);
  if (!lineRefused(job, line)) throw new Error(`Câu ${line + 1} không bị từ chối`);
  const text = await rewordRefusedLine(job, line);
  if (text) await draftWords(sessionId, scriptId, line, text);
  return text;
}

export async function restore(sessionId: string, scriptId: string): Promise<null> {
  const job = await jobOf(sessionId, scriptId);
  const run = (j: VideoJob) => restorePrevious(j, nowIso());
  run(job);
  await scriptFollowsVideo(await update(keyOf(sessionId, scriptId), run));
  await followSubtitlesOf(keyOf(sessionId, scriptId));
  return null;
}

const OLD_JOB_FILE = "job-cach-cu.json";

export async function remake(sessionId: string, scriptId: string): Promise<null> {
  const old = await jobOf(sessionId, scriptId);
  if (!old.dubbed) throw new Error("Video này không làm theo cách cũ");
  await committedOrThrow(sessionId, scriptId);
  await assertHasPlace(sessionId);
  await writes.get(keyOf(sessionId, scriptId))?.catch(() => undefined);
  await copyFile(join(jobDir(old), JOB_FILE), join(jobDir(old), OLD_JOB_FILE));
  const bumped: VideoJob = { ...old, oldFiles: true, rev: (old.rev ?? 0) + 1 };
  jobs.set(keyOf(sessionId, scriptId), bumped);
  recordDerived(() => jobEvents(old, bumped));
  const direction = anchoredDirection(old.direction, old.lines);
  await createJob(sessionId, scriptId, true, "idle", direction, (current) =>
    Boolean(current?.dubbed),
  );
  await stage(sessionId, [scriptId]);
  return null;
}

export async function retryShot(
  sessionId: string,
  scriptId: string,
  shot: number,
  note?: string,
  model?: string,
): Promise<null> {
  await ensureLoaded();
  await committedOrThrow(sessionId, scriptId);
  const current = jobs.get(keyOf(sessionId, scriptId));
  if (current) retryShotState(current, shot, nowIso(), note, model);
  if (!current || !makingVideo(current)) await assertRoomFor(1);
  await update(keyOf(sessionId, scriptId), (job) =>
    raisedForWorkByHand(
      retryShotState(job, shot, nowIso(), note, model),
      retryPriceUsd(job, shot, clipRatesNow(), note, model) ?? 0,
      clipRatesNow(),
    ),
  );
  return null;
}

const atTempo =
  (tempo: unknown) =>
  ({ tempo: _old, ...job }: VideoJob): VideoJob => {
    const chosen = pickedTempo(tempo) ?? 1;
    return chosen === 1 ? job : { ...job, tempo: chosen };
  };

export async function setTempo(sessionId: string, scriptId: string, tempo: unknown): Promise<null> {
  await ensureLoaded();
  await update(keyOf(sessionId, scriptId), atTempo(tempo));
  return null;
}

export async function setPickedTempo(sessionId: string, tempo: unknown): Promise<null> {
  await ensureLoaded();
  const own = [...jobs.values()].filter((j) => j.sessionId === sessionId);
  const ifStillPicked = (j: VideoJob) => (j.picked ? atTempo(tempo)(j) : j);
  await Promise.all(own.map((job) => update(jobKey(job), ifStillPicked)));
  return null;
}

export async function pickVideos(
  sessionId: string,
  scriptIds: unknown,
  picked: unknown,
): Promise<null> {
  if (!Array.isArray(scriptIds) || typeof picked !== "boolean") {
    throw new Error("Chưa chọn video");
  }
  const run = (j: VideoJob) => withPicked(j, picked);
  const own = await Promise.all(scriptIds.map((id) => jobOf(sessionId, String(id))));
  const keys = own.map(jobKey);
  for (const key of keys) run(jobs.get(key) as VideoJob);
  await Promise.all(keys.map((key) => update(key, run)));
  return null;
}
