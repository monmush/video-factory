import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { dueForPacking } from "../../../shared/archive";
import type { Session, Workspace } from "../../../shared/ipc";
import type { VideoJob } from "../../../shared/video-job";
import { packable, SMALL_PICTURES, trimmable } from "../../../shared/video-storage";
import { dropUnkeptMaterial } from "../../material";
import { afterPendingChanges, getWorkspace } from "../../store";
import { smallPicture } from "../ffmpeg";
import { removePackedEntries, trimVideoFolder } from "../trim";
import { ensureLoaded, makingVideosInSeries } from "./loading";
import { fileExists, jobDir, jobs, nowIso } from "./state";
import { update } from "./store";

export async function trimFinishedVideos(): Promise<{ videos: number; bytes: number }> {
  await ensureLoaded();
  let videos = 0;
  let bytes = 0;
  for (const [key, job] of [...jobs]) {
    if (!trimmable(job)) continue;
    const removed = await trimVideoFolder(jobDir(job), job, () => jobs.get(key) === job);
    if (removed > 0) videos += 1;
    bytes += removed;
  }
  return { videos, bytes };
}

async function finalOnDisk(job: VideoJob): Promise<boolean> {
  if (!job.final) return false;
  const info = await stat(join(jobDir(job), job.final)).catch(() => null);
  return Boolean(info?.isFile() && info.size > 0);
}

async function madeSmallPictures(job: VideoJob): Promise<boolean> {
  const dir = jobDir(job);
  const files = [...new Set(job.frames.flatMap((f) => (f.file ? [f.file] : [])))];
  try {
    await mkdir(join(dir, SMALL_PICTURES), { recursive: true });
    for (const file of files) {
      if (!(await fileExists(join(dir, file)))) continue;
      await smallPicture(join(dir, file), join(dir, SMALL_PICTURES, `${file}.jpg`));
    }
    return true;
  } catch (error) {
    console.error(`[storage] could not make small pictures for ${job.scriptId}`, error);
    return false;
  }
}

type ArchivedSession = Pick<Session, "id" | "seriesId" | "archivedAt">;

const archivedSince = (ws: Workspace, session: ArchivedSession) =>
  ws.sessions.some((s) => s.id === session.id && s.archivedAt === session.archivedAt);

function recordPacked(
  key: string,
  job: VideoJob,
  session: ArchivedSession,
): Promise<VideoJob | null> {
  return afterPendingChanges(async (ws) => {
    if (!archivedSince(ws, session)) return null;
    const after = await update(key, (j) =>
      j === job && packable(j) ? { ...j, packedAt: nowIso(), previous: undefined } : j,
    );
    return after?.packedAt ? after : null;
  });
}

const removePacked = (key: string, job: VideoJob) =>
  removePackedEntries(jobDir(job), job, () => jobs.get(key) === job);

async function packVideo(key: string, session: ArchivedSession): Promise<number | null> {
  const job = jobs.get(key);
  if (!job || !packable(job)) return null;
  if (!(await finalOnDisk(job)) || !(await madeSmallPictures(job))) return null;
  const packed = await recordPacked(key, job, session);
  return packed ? removePacked(key, packed) : null;
}

async function packSession(session: ArchivedSession): Promise<{ videos: number; bytes: number }> {
  let videos = 0;
  let bytes = 0;
  const keys = [...jobs].filter(([, job]) => job.sessionId === session.id).map(([key]) => key);
  for (const key of keys) {
    const removed = await packVideo(key, session);
    if (removed === null) continue;
    videos += 1;
    bytes += removed;
  }
  return { videos, bytes };
}

async function removeLeftoversOfPackedVideos(): Promise<number> {
  let bytes = 0;
  for (const [key, job] of [...jobs]) if (job.packedAt) bytes += await removePacked(key, job);
  return bytes;
}

const packedAndNeverSavedIn = (seriesId: string, sessionIds: ReadonlySet<string>) => () =>
  makingVideosInSeries(seriesId)
    ? []
    : [...jobs.values()].filter((j) => sessionIds.has(j.sessionId) && j.packedAt && !j.savedAt);

async function dropMaterialOfPackedVideos(due: readonly ArchivedSession[]): Promise<void> {
  for (const seriesId of new Set(due.map((s) => s.seriesId))) {
    const sessionIds = new Set(due.filter((s) => s.seriesId === seriesId).map((s) => s.id));
    await dropUnkeptMaterial(seriesId, packedAndNeverSavedIn(seriesId, sessionIds));
  }
}

export async function packArchivedVideos(
  now = Date.now(),
): Promise<{ videos: number; bytes: number }> {
  await ensureLoaded();
  let videos = 0;
  let bytes = await removeLeftoversOfPackedVideos();
  const due = (await getWorkspace()).sessions.filter((s) => dueForPacking(s, now));
  for (const session of due) {
    const result = await packSession(session);
    videos += result.videos;
    bytes += result.bytes;
  }
  await dropMaterialOfPackedVideos(due);
  return { videos, bytes };
}
