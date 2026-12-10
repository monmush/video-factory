import { randomUUID } from "node:crypto";
import { access, constants, copyFile, link, mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BrowserWindow, dialog } from "electron";
import { BOOKEND_SLOTS, type BookendSlot } from "../../../shared/bookends";
import { withSaved } from "../../../shared/download";
import { unstarted } from "../../../shared/edit-in-place";
import { jobTempo } from "../../../shared/tempo";
import {
  type BatchNames,
  batchFolderName,
  exportableVideos,
  exportPlan,
  freeFileName,
  pickedVideos,
  sameFileName,
} from "../../../shared/video-export";
import type { VideoJob } from "../../../shared/video-job";
import { getBoard } from "../../board";
import { markVideoKept } from "../../material";
import { bookendsDir } from "../../paths";
import { saveFolderForBatch } from "../../save-folder";
import { getWorkspace } from "../../store";
import { renderDelivery } from "../ffmpeg";
import { readLook, saveLook } from "../look";
import { ensureLoaded } from "./loading";
import { frameInputs } from "./pictures";
import { assets, jobDir, jobKey, jobs, keyOf, nowIso } from "./state";
import { update } from "./store";

async function markSaved(saved: VideoJob): Promise<void> {
  await update(jobKey(saved), (j) => withSaved(j, saved, nowIso()));
}

export async function saveFinal(sessionId: string, scriptId: string): Promise<string | null> {
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job?.final) throw new Error("Video chưa xong");
  const delivery = await deliveryOf(job, job.final);
  const safe = (job.title || "video")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim()
    .slice(0, 80);
  const options: Electron.SaveDialogOptions = {
    title: "Tải video xuống",
    defaultPath: `${safe || "video"}.mp4`,
    filters: [{ name: "Video", extensions: ["mp4"] }],
  };
  const win = BrowserWindow.getFocusedWindow();
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return null;
  const destination = result.filePath;
  if (isPlainCopy(delivery)) await copyFile(delivery.body, destination);
  else
    await renderedForDelivery(delivery, dirname(destination), (rendered) =>
      rename(rendered, destination),
    );
  await markSaved(job);
  await keepLook(job);
  await keepMaterial(job);
  return result.filePath;
}

const BOOKEND_MISSING = "Không tìm thấy intro/outro của series";

type Delivery = { body: string; tempo: number } & Partial<Record<BookendSlot, string>>;

const isPlainCopy = (delivery: Delivery) =>
  delivery.tempo === 1 && BOOKEND_SLOTS.every((slot) => !delivery[slot]);

async function deliveryOf(job: VideoJob, final: string): Promise<Delivery> {
  const bookends = (await getWorkspace()).series.find((s) => s.id === job.seriesId)?.bookends;
  const delivery: Delivery = { body: join(jobDir(job), final), tempo: jobTempo(job) };
  for (const slot of BOOKEND_SLOTS) {
    const bookend = bookends?.[slot];
    if (!bookend) continue;
    const path = join(bookendsDir(job.seriesId), bookend.file);
    await access(path).catch(() => {
      throw new Error(BOOKEND_MISSING);
    });
    delivery[slot] = path;
  }
  return delivery;
}

async function renderedForDelivery(
  delivery: Delivery,
  folder: string,
  place: (rendered: string) => Promise<void>,
): Promise<void> {
  const rendered = join(folder, `.${randomUUID()}.mp4.tmp`);
  try {
    await renderDelivery({ ...delivery, out: rendered });
    await place(rendered);
  } finally {
    await rm(rendered, { force: true });
  }
}

async function deliverWithoutOverwriting(
  delivery: Delivery,
  folder: string,
  base: string,
  taken: Set<string>,
): Promise<void> {
  if (isPlainCopy(delivery)) {
    await placeWithoutOverwriting(folder, base, taken, (target) =>
      copyFile(delivery.body, target, constants.COPYFILE_EXCL),
    );
    return;
  }
  await renderedForDelivery(delivery, folder, (rendered) =>
    placeWithoutOverwriting(folder, base, taken, (target) => link(rendered, target)),
  );
}

async function placeWithoutOverwriting(
  folder: string,
  base: string,
  taken: Set<string>,
  place: (target: string) => Promise<void>,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const name = freeFileName(base, taken);
    taken.add(sameFileName(name));
    try {
      await place(join(folder, name));
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error(`No free file name for ${base}`);
}

const keepMaterial = (job: VideoJob) =>
  markVideoKept(job).catch((error) => console.error("[material] could not mark kept", error));

async function keepLook(job: VideoJob): Promise<void> {
  if (job.packedAt) return;
  try {
    const inputs = await frameInputs(job);
    await saveLook(job, jobDir(job), await assets(), inputs?.place);
    await noStopOnceLookKept(job.seriesId);
  } catch (error) {
    console.error("[video] could not save the series look", error);
  }
}

const stopsUnstarted = (job: VideoJob) => Boolean(job.pause) && unstarted(job);

export async function noStopOnceLookKept(seriesId: string): Promise<void> {
  if (!(await readLook(seriesId))) return;
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || !stopsUnstarted(job)) continue;
    await update(jobKey(job), (j) => {
      if (!stopsUnstarted(j)) return j;
      const { pause: _, ...rest } = j;
      return rest;
    }).catch((error) => console.error("[video] could not remove the stop", error));
  }
}

async function batchNames(sessionId: string): Promise<BatchNames> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  return { series: series?.name, session: session?.name ?? "" };
}

export async function saveFinals(
  sessionId: string,
): Promise<{ folder: string; failed: string[] } | null> {
  await ensureLoaded();
  const board = await getBoard(sessionId);
  const own = new Map(
    [...jobs.values()].filter((j) => j.sessionId === sessionId).map((j) => [j.scriptId, j]),
  );
  const videos = exportableVideos(board.scripts, own);
  const { files } = exportPlan(videos, pickedVideos(videos));
  if (!files.length) throw new Error("Chưa chọn video");
  const parent = await saveFolderForBatch();
  if (!parent) return null;
  const folder = join(parent, batchFolderName(await batchNames(sessionId), new Date()));
  await mkdir(folder, { recursive: true });
  const taken = new Set((await readdir(folder)).map(sameFileName));
  const failed: string[] = [];
  const lookFrom = new Set<string>();
  for (const file of files) {
    const job = own.get(file.scriptId) as VideoJob;
    try {
      await deliverWithoutOverwriting(await deliveryOf(job, file.final), folder, file.base, taken);
      await markSaved(job);
      if (file.inUse) lookFrom.add(file.scriptId);
    } catch (error) {
      console.error(`[video] could not save video #${file.number}`, error);
      failed.push(file.scriptId);
    }
  }
  for (const scriptId of lookFrom) await keepLook(own.get(scriptId) as VideoJob);
  for (const scriptId of lookFrom) await keepMaterial(own.get(scriptId) as VideoJob);
  return { folder, failed };
}
