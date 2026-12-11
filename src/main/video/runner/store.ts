import { join } from "node:path";
import { BrowserWindow } from "electron";
import { jobEvents } from "../../../shared/activity";
import { clocked } from "../../../shared/phase-clock";
import {
  nextAverage,
  retryNetworkNow,
  type StepAverages,
  settle,
  type VideoJob,
} from "../../../shared/video-job";
import { trimmable } from "../../../shared/video-storage";
import { recordDerived } from "../../activity";
import { asOwnerWork } from "../../agent/outside-work";
import { fileWhenMade } from "../../material";
import { dataFile, writeJsonAtomic } from "../../paths";
import { providerMode } from "../../providers";
import { trimVideoFolder } from "../trim";
import { noticeMaking } from "./notices";
import {
  AVERAGES_FILE,
  abandoned,
  averages,
  awaitingTrim,
  clipRatesNow,
  currentAverages,
  JOB_FILE,
  jobDir,
  jobs,
  lastPoll,
  nowIso,
  writes,
} from "./state";

let awakeSince = Date.now();

export function measuredSince(step: keyof StepAverages, startedMs: number) {
  const spansSleepOrRestart = !(startedMs >= awakeSince);
  const seconds = (Date.now() - startedMs) / 1000;
  if (!averages || spansSleepOrRestart || !(seconds > 0)) return;
  const mode = providerMode();
  averages[mode] = { ...averages[mode], [step]: nextAverage(averages[mode][step], seconds) };
  void writeJsonAtomic(dataFile(AVERAGES_FILE), averages).catch(() => undefined);
}

export function emit(job: VideoJob) {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("video:job", {
      job,
      averages: currentAverages(),
      clipRates: clipRatesNow(),
    });
  }
  noticeMaking();
}

export async function update(
  key: string,
  change: (job: VideoJob) => VideoJob,
): Promise<VideoJob | null> {
  const current = jobs.get(key);
  if (!current) {
    const left = abandoned.get(key);
    if (left) abandoned.set(key, change(left));
    return null;
  }
  const next = clocked(current, settle({ ...change(current), updatedAt: nowIso() }), Date.now());
  jobs.set(key, next);
  fileWhenMade(current, next, jobDir(next));
  if (trimmable(next) && !trimmable(current)) awaitingTrim.add(key);
  recordDerived(() => jobEvents(current, next));
  await save(key, next);
  trimOnceSaved(key, next);
  emit(next);
  schedule();
  return next;
}

function trimOnceSaved(key: string, saved: VideoJob) {
  const stillSaved = () => jobs.get(key) === saved;
  if (!awaitingTrim.has(key) || !stillSaved() || !trimmable(saved)) return;
  void trimVideoFolder(jobDir(saved), saved, stillSaved)
    .then(() => {
      if (stillSaved()) awaitingTrim.delete(key);
    })
    .catch((error) => console.error("[storage] could not trim a finished video", error));
}

export function save(key: string, job: VideoJob): Promise<unknown> {
  const write = (writes.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() =>
      jobs.has(key) ? writeJsonAtomic(join(jobDir(job), JOB_FILE), jobs.get(key)) : null,
    );
  writes.set(key, write);
  return write;
}

export async function wokeUp() {
  awakeSince = Date.now();
  for (const [key, job] of [...jobs]) {
    if (job.offline) await update(key, (j) => retryNetworkNow(j, Date.now()));
  }
  lastPoll.clear();
  schedule();
}

let scheduled = false;

let pump: () => void = () => undefined;

export function setPump(run: () => void) {
  pump = run;
}

export function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    asOwnerWork(pump);
  }, 50);
}
