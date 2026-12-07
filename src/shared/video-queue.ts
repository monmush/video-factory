import { stepKey, stepsOut } from "./paid-work";
import { type JobAction, type JobFrame, madeByProvider, type VideoJob } from "./video-job";

export const PROVIDER_REQUESTS_AT_ONCE = 20;

const REQUESTS_ONE_VIDEO_KEEPS_BUSY = 5;

const MIN_MS_BETWEEN_STATUS_CHECKS = 200;

export const videosAtOnce = (requestsAtOnce: number) =>
  Math.max(1, Math.floor(requestsAtOnce / REQUESTS_ONE_VIDEO_KEEPS_BUSY));

const shotMadeByProvider = (job: Pick<VideoJob, "shots">, index: number) => {
  const shot = job.shots[index];
  return shot ? madeByProvider(shot) : false;
};

export const sendsRequest = (job: Pick<VideoJob, "shots">, action: JobAction) =>
  action.kind === "frame" ||
  action.kind === "submit-segment" ||
  action.kind === "submit-swap" ||
  action.kind === "submit-sound" ||
  action.kind === "submit-voice" ||
  (action.kind === "submit-shot" && shotMadeByProvider(job, action.index));

export const requestsInFlight = (job: VideoJob): string[] => stepsOut(job).map(stepKey);

type QueuePlace = Pick<VideoJob, "queuedAt" | "scriptId" | "sessionId">;

export const queuedBefore = (a: QueuePlace, b: QueuePlace) =>
  a.queuedAt.localeCompare(b.queuedAt) ||
  a.scriptId.localeCompare(b.scriptId) ||
  a.sessionId.localeCompare(b.sessionId);

export interface BudgetPass<T> {
  granted: T[];
  held: number;
  freeSlots: number;
}

type Planned = { job: QueuePlace & Pick<VideoJob, "shots">; action: JobAction; busyKey: string };

export function withinBudget<T extends Planned>(
  planned: readonly T[],
  placesTaken: ReadonlySet<string>,
  requestsAtOnce: number,
): BudgetPass<T> {
  let freeSlots = Math.max(0, requestsAtOnce - placesTaken.size);
  let held = 0;
  const granted: T[] = [];
  for (const item of [...planned].sort((a, b) => queuedBefore(a.job, b.job))) {
    if (!sendsRequest(item.job, item.action) || placesTaken.has(item.busyKey)) {
      granted.push(item);
    } else if (freeSlots > 0) {
      freeSlots--;
      granted.push(item);
    } else {
      held++;
    }
  }
  return { granted, held, freeSlots };
}

const askedFor = (frame: JobFrame) => Boolean(frame.file || frame.requestId || frame.sending);

const askedForItsPictures = (job: VideoJob) => Boolean(job.plan) && job.frames.every(askedFor);

export function videoToStart(
  jobs: readonly VideoJob[],
  pass: Pick<BudgetPass<unknown>, "held" | "freeSlots">,
  requestsAtOnce: number,
): VideoJob | null {
  const first = jobs.filter((j) => j.status === "waiting").sort(queuedBefore)[0];
  if (!first) return null;
  const running = jobs.filter((j) => j.status === "running");
  if (running.length >= videosAtOnce(requestsAtOnce)) return null;
  if (pass.held > 0 || pass.freeSlots === 0) return null;
  return running.every(askedForItsPictures) ? first : null;
}

export const pollEveryMs = (baseMs: number, inFlightPolls: number) =>
  Math.max(baseMs, inFlightPolls * MIN_MS_BETWEEN_STATUS_CHECKS);
