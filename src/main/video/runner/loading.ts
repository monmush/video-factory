import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { seriesPickedModels } from "../../../shared/cost/budget";
import { withRecordedCharges } from "../../../shared/cost/charges";
import type { ClipRates } from "../../../shared/cost/clip-rates";
import { editsInPlace, unstarted } from "../../../shared/edit-in-place";
import type { Asset, Workspace } from "../../../shared/ipc";
import { finishedVideo } from "../../../shared/material";
import { withMaterialAvailability } from "../../../shared/material-offer";
import type { JobModels } from "../../../shared/models";
import { makingVideo, type PaidWork, paidWork } from "../../../shared/paid-work";
import { restartedClock } from "../../../shared/phase-clock";
import { assertCommitted } from "../../../shared/ready-check";
import { reconcileJob, sendingMarks } from "../../../shared/request-reconcile";
import { seriesPlaceId, seriesPlaces, withPlaceOfOldVideo } from "../../../shared/series-place";
import { MADE_THE_OLD_WAY } from "../../../shared/video-fix";
import { followSeriesModels, migrateJob, modelsOf, type VideoJob } from "../../../shared/video-job";
import { getBoard } from "../../board";
import { fileVideosMade } from "../../material";
import { orderAttempts } from "../../paid-order";
import { mediaDir, removeStaleTmp } from "../../paths";
import { getWorkspace } from "../../store";
import { openAttemptIds, removeUnreferencedAttempts } from "../../submit-attempts";
import { openFalRequests } from "../../usage";
import { availabilityIn } from "../material-staging";
import { clipRatesNow, JOB_FILE, jobKey, jobs, keyOf, loadAverages, stagings } from "./state";
import { save } from "./store";

export let loaded: Promise<void> | null = null;

export async function paidWorkOf(sessionIds: readonly string[]): Promise<PaidWork> {
  await ensureLoaded();
  return paidWork(
    [...jobs.values()].filter((job) => sessionIds.includes(job.sessionId)),
    clipRatesNow(),
  );
}

const atWork = (key: string, job: VideoJob) =>
  makingVideo(job) || Boolean(job.planning) || Boolean(job.recut) || stagings.has(key);

export async function makingVideosIn(sessionId: string): Promise<boolean> {
  await ensureLoaded();
  return [...jobs].some(([key, job]) => job.sessionId === sessionId && atWork(key, job));
}

export const makingVideosInSeries = (seriesId: string) =>
  [...jobs].some(([key, job]) => job.seriesId === seriesId && atWork(key, job));

interface LoadedJob {
  job: VideoJob;
  folder: string;
  changed: boolean;
}

async function readJobs(ws: Workspace): Promise<LoadedJob[]> {
  const open = await openFalRequests();
  const uncertain = await openAttemptIds().catch((error: unknown) => {
    console.warn("[video] could not read the attempt files; every mark is kept:", error);
    return null;
  });
  const seriesOf = (seriesId: string) => ws.series.find((s) => s.id === seriesId);
  const read: LoadedJob[] = [];
  for (const session of ws.sessions) {
    const dir = join(mediaDir(session.seriesId, session.id), "videos");
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      const folder = join(dir, name);
      await removeStaleTmp(folder);
      let raw: string;
      try {
        raw = await readFile(join(folder, JOB_FILE), "utf8");
      } catch {
        continue;
      }
      try {
        const migrated = migrateJob(JSON.parse(raw));
        const series = seriesOf(migrated.seriesId);
        const job = restartedClock(
          followSeriesModels(
            withRecordedCharges(migrated),
            series ? seriesPickedModels(series) : undefined,
          ),
          Date.now(),
        );
        delete job.planning;
        delete job.planningSteps;
        const pinned = withPlaceOfOldVideo(job, seriesPlaceId(series, ws.assets));
        const found = reconcileJob(pinned, open, uncertain ?? new Set(sendingMarks(pinned)));
        if (found.attached.length) {
          console.log(`[video] ${name}: attached ${found.attached.join(", ")}`);
        }
        read.push({ job: found.job, folder, changed: found.job !== job });
      } catch (error) {
        console.warn(`[video] could not read ${name}/${JOB_FILE}:`, (error as Error).message);
      }
    }
  }
  return read;
}

const plannedAndUnfinished = (job: VideoJob) => Boolean(job.plan) && !finishedVideo(job);

async function availabilityOnLoad(
  seriesId: string,
  assets: readonly Asset[],
): Promise<(job: VideoJob) => VideoJob> {
  try {
    return await availabilityIn(seriesId);
  } catch (error) {
    console.error(`[material] could not read Tư liệu of ${seriesId}; no links kept`, error);
    return (job) => withMaterialAvailability(job, { items: [], assets });
  }
}

async function withStoreAsItIs(read: LoadedJob[], assets: readonly Asset[]): Promise<LoadedJob[]> {
  const following = read.filter(({ job }) => plannedAndUnfinished(job));
  const available = new Map<string, (job: VideoJob) => VideoJob>();
  for (const seriesId of new Set(following.map(({ job }) => job.seriesId))) {
    available.set(seriesId, await availabilityOnLoad(seriesId, assets));
  }
  return read.map((loaded) => {
    const follow = plannedAndUnfinished(loaded.job)
      ? available.get(loaded.job.seriesId)
      : undefined;
    const job = follow ? follow(loaded.job) : loaded.job;
    return job === loaded.job ? loaded : { ...loaded, job, changed: true };
  });
}

async function loadAll(): Promise<void> {
  await loadAverages();
  const ws = await getWorkspace();
  const read = await readJobs(ws);
  await fileVideosMade(read.filter(({ job }) => !finishedVideo(job)));
  const loadedJobs = await withStoreAsItIs(read, ws.assets);
  for (const { job } of loadedJobs) jobs.set(jobKey(job), job);
  await removeAttemptsNoOneNeeds();
  for (const { job } of loadedJobs.filter(({ changed }) => changed)) {
    save(jobKey(job), job).catch((error) =>
      console.error(`[video] ${jobKey(job)}: could not save after loading`, error),
    );
  }
  void fileVideosMade(loadedJobs.filter(({ job }) => finishedVideo(job)));
}

async function removeAttemptsNoOneNeeds(): Promise<void> {
  try {
    const referenced = new Set([
      ...[...jobs.values()].flatMap(sendingMarks),
      ...(await orderAttempts()),
    ]);
    await removeUnreferencedAttempts(referenced, Date.now());
  } catch (error) {
    console.warn("[video] could not tidy the attempt files:", (error as Error).message);
  }
}

export function ensureLoaded() {
  loaded ??= loadAll();
  return loaded;
}

export const isMakingVideo = () => [...jobs.values()].some((job) => job.status === "running");

export async function jobsInSeries(seriesId: string): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()].filter((j) => j.seriesId === seriesId);
}

export async function clipRates(): Promise<ClipRates> {
  await ensureLoaded();
  return clipRatesNow();
}

export async function allJobs(): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()];
}

export async function jobsFor(sessionId: string): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()].filter((j) => j.sessionId === sessionId);
}

export async function boardNow(sessionId: string) {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  const board = await getBoard(sessionId);
  const find = (id: string) => board.scripts.find((s) => s.id === id && !s.deletedAt);
  return { ws, session, series, board, find, places: seriesPlaces(series, ws.assets) };
}

export async function modelsOfStartedVideo(
  sessionId: string,
  scriptId: string,
): Promise<JobModels> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job || job.status === "idle") throw new Error("Video này chưa bắt đầu tạo");
  if (job.dubbed) throw new Error(MADE_THE_OLD_WAY);
  return modelsOf(job);
}

export async function committedOrThrow(sessionId: string, scriptId: string) {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  assertCommitted(session, (await getBoard(sessionId)).scripts, scriptId);
}

export async function videoStarted(sessionId: string, scriptId: string): Promise<boolean> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  return Boolean(job && !unstarted(job));
}

export async function changesInPlace(
  sessionId: string,
  scriptId: string,
  sent: boolean,
): Promise<boolean> {
  await ensureLoaded();
  return editsInPlace(sent, jobs.get(keyOf(sessionId, scriptId)));
}

export const jobOf = async (sessionId: string, scriptId: string) => {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job) throw new Error("Kịch bản này chưa có video");
  return job;
};

export async function jobFor(sessionId: string, scriptId: string): Promise<VideoJob | null> {
  await ensureLoaded();
  return jobs.get(keyOf(sessionId, scriptId)) ?? null;
}
