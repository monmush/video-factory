import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SendUnderway } from "../../../shared/cost/ceiling";
import { clipRatesOf } from "../../../shared/cost/clip-bills";
import type { ClipRates } from "../../../shared/cost/clip-rates";
import type { Asset } from "../../../shared/ipc";
import {
  type JobFrame,
  plannedFrame,
  revFile,
  type StepAverages,
  type VideoJob,
} from "../../../shared/video-job";
import { dataFile, mediaDir } from "../../paths";
import { providerMode } from "../../providers";
import { getWorkspace } from "../../store";

export const JOB_FILE = "job.json";

export const AVERAGES_FILE = "video-averages.json";

export const keyOf = (sessionId: string, scriptId: string) => `${sessionId}/${scriptId}`;

export const jobKey = (job: VideoJob) => keyOf(job.sessionId, job.scriptId);

export const jobDir = (job: Pick<VideoJob, "seriesId" | "sessionId" | "scriptId">) =>
  join(mediaDir(job.seriesId, job.sessionId), "videos", job.scriptId);

export const nowIso = () => new Date().toISOString();

export const jobs = new Map<string, VideoJob>();

export const clipRatesNow = (): ClipRates => clipRatesOf([...jobs.values()]);

export const busy = new Set<string>();

export const lastPoll = new Map<string, number>();

export const pollTroubles = new Map<string, number>();

export const writes = new Map<string, Promise<unknown>>();

export const inProgress = new Map<string, Promise<void>>();

export const abandoned = new Map<string, VideoJob>();

const DEFAULT_AVERAGES: Record<"live" | "fixture", StepAverages> = {
  live: { plan: 70, frame: 45, shot: 150, assemble: 20 },
  fixture: { plan: 3, frame: 4, shot: 8, assemble: 5 },
};

export let averages: Record<"live" | "fixture", StepAverages> | null = null;

export async function loadAverages() {
  try {
    const saved = JSON.parse(await readFile(dataFile(AVERAGES_FILE), "utf8"));
    averages = {
      live: { ...DEFAULT_AVERAGES.live, ...saved.live },
      fixture: { ...DEFAULT_AVERAGES.fixture, ...saved.fixture },
    };
  } catch {
    averages = structuredClone(DEFAULT_AVERAGES);
  }
}

export const currentAverages = (): StepAverages => (averages ?? DEFAULT_AVERAGES)[providerMode()];

export const awaitingTrim = new Set<string>();

export const fileExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

export const settledWithin = (ms: number, work: readonly (Promise<unknown> | undefined)[]) =>
  new Promise<void>((resolve) => {
    const late = setTimeout(resolve, ms);
    void Promise.allSettled(work).then(() => {
      clearTimeout(late);
      resolve();
    });
  });

export const stagings = new Map<string, AbortController>();

export const sendsUnderway = new Set<string>();

export const underwayPrices = new Map<string, SendUnderway>();

export async function assets(): Promise<Asset[]> {
  return (await getWorkspace()).assets;
}

export const frameFile = (job: VideoJob, frame: JobFrame) =>
  revFile(job, `still-${frame.id.replace(/[^a-z0-9-]+/gi, "-")}`, "png");

export const redoFrameFile = (job: VideoJob, frame: JobFrame) =>
  revFile(job, `redo-still-${frame.id.replace(/[^a-z0-9-]+/gi, "-")}`, "png");

export const planned = plannedFrame;

export const actionsHeldUntil = new Map<string, number>();

export const shotClipFile = (job: VideoJob, index: number) =>
  revFile(job, `shot-${String(index + 1).padStart(2, "0")}`, "mp4");
