import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { BrowserWindow } from "electron";
import { jobRemoved } from "../../../shared/activity";
import { unstarted } from "../../../shared/edit-in-place";
import type { Asset, Script } from "../../../shared/ipc";
import { paceFor, scriptTargetSec } from "../../../shared/pace";
import { followProduct } from "../../../shared/product-follow";
import {
  basisFits,
  classifyScriptEdit,
  listFitsPlan,
  type RestageBasis,
} from "../../../shared/restage";
import { seriesTargetSec } from "../../../shared/series-guide";
import type { SeriesPlaces } from "../../../shared/series-place";
import type { ShotList } from "../../../shared/shot-list";
import { freeSettle } from "../../../shared/staging-status";
import { repaced, spokenLines, type VideoJob, withSpeech } from "../../../shared/video-job";
import { record } from "../../activity";
import { followVideoWords } from "../../board";
import { writeJsonAtomic } from "../../paths";
import { getWorkspace } from "../../store";
import { boardNow, ensureLoaded } from "./loading";
import { JOB_FILE, jobDir, jobKey, jobs, keyOf, stagings, writes } from "./state";
import { update } from "./store";

async function removeJob(key: string) {
  const job = jobs.get(key);
  if (!job || !unstarted(job)) return;
  jobs.delete(key);
  record(jobRemoved(job));
  await writes.get(key)?.catch(() => undefined);
  writes.delete(key);
  await rm(job.oldFiles ? join(jobDir(job), JOB_FILE) : jobDir(job), {
    recursive: true,
    force: true,
  });
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("video:job-removed", {
      sessionId: job.sessionId,
      scriptId: job.scriptId,
    });
  }
}

export async function syncScripts(sessionId: string, scripts: Script[]) {
  await ensureLoaded();
  const ws = await getWorkspace();
  const seriesId = ws.sessions.find((s) => s.id === sessionId)?.seriesId;
  const fallbackSec = seriesTargetSec(ws.series.find((s) => s.id === seriesId) ?? {});
  for (const job of [...jobs.values()]) {
    if (job.sessionId !== sessionId) continue;
    const script = scripts.find((s) => s.id === job.scriptId);
    await followScriptNow(job, script, ws.assets, fallbackSec);
  }
}

async function followScriptNow(
  job: VideoJob,
  script: Script | undefined,
  all: readonly Asset[],
  seriesFallbackSec: number,
) {
  const key = jobKey(job);
  const { abort, step } = freeSettle(job, script);
  if (abort) stagings.get(key)?.abort();
  try {
    if (step === "remove") await removeJob(key);
    if (step === "keep" && script?.status === "ready") {
      const pace = paceFor(job.lines, scriptTargetSec(script, seriesFallbackSec));
      if (repaced(job, pace) !== job) await update(key, (j) => (j === job ? repaced(j, pace) : j));
    }
    if (step === "product" && script) {
      const followed = followProduct(job, script, productOf(all));
      if (followed.kind !== "patched") {
        console.log(`[video] product change leaves the staging outdated (${followed.why})`);
        return;
      }
      const next = await update(key, (j) => (j === job ? withSpeech(followed.job) : j));
      if (!next?.plan) return;
      await writeJsonAtomic(join(jobDir(next), "plan.json"), next.plan);
      if (next.live) await writeJsonAtomic(join(jobDir(next), "live-plan.json"), next.live);
      await followScriptNow(next, script, all, seriesFallbackSec);
    }
  } catch (error) {
    console.warn("[video] could not follow the script:", (error as Error).message);
  }
}

const productOf = (all: readonly Asset[]) => (id: string) => {
  const a = all.find((x) => x.id === id && x.kind === "product");
  return a ? { id: a.id, name: a.name } : null;
};

async function plannedBasis(job: VideoJob): Promise<RestageBasis | undefined> {
  const { plan, live, productIds } = job;
  if (!plan || !live || plan.source !== "ai" || !productIds) return undefined;
  try {
    const saved = JSON.parse(
      await readFile(join(jobDir(job), "shot-list.json"), "utf8"),
    ) as ShotList;
    const list: ShotList = { ...saved, shots: plan };
    if (!listFitsPlan(list, live.plan)) return undefined;
    return { lines: job.lines, productIds, ...(job.placeId ? { placeId: job.placeId } : {}), list };
  } catch {
    return undefined;
  }
}

export async function restageBasis(
  job: VideoJob,
  script: Script,
  places: SeriesPlaces,
): Promise<RestageBasis | undefined> {
  const basis = job.plan ? await plannedBasis(job) : job.restageFrom;
  if (!basis || !basisFits(basis, script, places)) return undefined;
  const edit = classifyScriptEdit(basis.lines, spokenLines(script.lines));
  if (edit.kind === "full") {
    console.log(`[video] script edit stages again in full (${edit.why})`);
    return undefined;
  }
  return basis;
}

export async function followScript(sessionId: string, scriptId: string): Promise<void> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job) return;
  const { ws, series, find } = await boardNow(sessionId);
  await followScriptNow(job, find(scriptId), ws.assets, seriesTargetSec(series ?? {}));
}

export async function scriptFollowsVideo(
  job: VideoJob | null | undefined,
  reworded = false,
): Promise<void> {
  if (!job || job.dubbed || !(job.final || job.previous?.final || reworded)) return;
  try {
    await followVideoWords(job.sessionId, job.scriptId, job.lines);
  } catch (error) {
    console.warn("[video] the script could not take the video's words:", (error as Error).message);
  }
}

export async function scriptsFollowTheirVideos(): Promise<void> {
  for (const job of [...jobs.values()]) await scriptFollowsVideo(job);
}
