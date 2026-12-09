import { segmentEstimateUsd } from "../model-requests";
import { sentRequests, stepKey } from "../paid-work";
import { reservedUsd, sendingOf } from "../request-reconcile";
import {
  type AtCeiling,
  type JobAction,
  type JobStep,
  resumeJob,
  segmentHeard,
  stopJob,
  type VideoJob,
} from "../video-job";
import { sendsRequest } from "../video-queue";
import { mayPayUnderCeiling } from "./budget";
import { spentUsd } from "./charges";
import {
  costToFinishUsd,
  frameUsd,
  inFlightUsd,
  replaysMaterialClip,
  shotEstimateUsd,
  soundAskUsd,
  takenFromMaterial,
} from "./estimate";
import { VOICE_SAMPLE_USD } from "./rates";
import { swapEstimateUsd } from "./swap-cost";

export const committedUsd = (job: VideoJob) => spentUsd(job) + inFlightUsd(job) + reservedUsd(job);

export function stepOfSend(action: JobAction): JobStep | null {
  switch (action.kind) {
    case "frame":
      return { frame: action.frame };
    case "submit-shot":
      return { shot: action.index };
    case "submit-segment":
      return { segment: action.segment };
    case "submit-swap":
      return { swap: action.segment };
    case "submit-sound":
      return { sound: action.sound };
    case "submit-voice":
      return { voice: action.voice };
    default:
      return null;
  }
}

export function stepPriceUsd(job: VideoJob, step: JobStep): number {
  if ("frame" in step) {
    const frame = job.frames.find((f) => f.id === step.frame);
    return frame ? frameUsd(job, frame) : 0;
  }
  if ("shot" in step) {
    const shot = job.shots.find((s) => s.index === step.shot);
    return shot ? shotEstimateUsd(job, shot) : 0;
  }
  if ("segment" in step) {
    const segment = job.segments?.find((s) => s.id === step.segment);
    return (segment && segmentEstimateUsd(job, segment)) ?? 0;
  }
  if ("swap" in step) {
    const segment = job.segments?.find((s) => s.id === step.swap);
    return segment ? swapEstimateUsd(job, segment) : 0;
  }
  if ("sound" in step) {
    const sound = job.sounds?.find((s) => s.id === step.sound);
    return sound ? soundAskUsd(job, sound) : 0;
  }
  return VOICE_SAMPLE_USD;
}

function mayStillBeFree(job: VideoJob, step: JobStep): boolean {
  if ("frame" in step) {
    const frame = job.frames.find((f) => f.id === step.frame);
    return Boolean(frame && (takenFromMaterial(frame) || !frame.paidNeeded));
  }
  if ("shot" in step) {
    const shot = job.shots.find((s) => s.index === step.shot);
    return Boolean(shot && replaysMaterialClip(job, shot));
  }
  return false;
}

const markedSending = (job: VideoJob, action: JobAction) => {
  const step = stepOfSend(action);
  return Boolean(step && sendingOf(job, step));
};

export function sendPriceUsd(job: VideoJob, action: JobAction): number {
  const step = stepOfSend(action);
  if (!step || sendingOf(job, step) || mayStillBeFree(job, step)) return 0;
  return stepPriceUsd(job, step);
}

export interface SendUnderway {
  action: JobAction;
  priceUsd: number;
}

function recordedOnJob(job: VideoJob, step: JobStep): boolean {
  const key = stepKey(step);
  return (
    Boolean(sendingOf(job, step)) || sentRequests(job).some((sent) => stepKey(sent.step) === key)
  );
}

export function underwayUsd(job: VideoJob, underway: readonly SendUnderway[]): number {
  return underway.reduce((n, { action, priceUsd }) => {
    const step = stepOfSend(action);
    return step && recordedOnJob(job, step) ? n : n + priceUsd;
  }, 0);
}

export interface CeilingPass {
  allowed: JobAction[];
  held: JobAction[];
}

export function withinCeiling(
  job: VideoJob,
  actions: readonly JobAction[],
  underway: readonly SendUnderway[] = [],
): CeilingPass {
  const ceiling = job.ceilingUsd;
  if (ceiling === undefined) return { allowed: [...actions], held: [] };
  let committed = committedUsd(job) + underwayUsd(job, underway);
  const allowed: JobAction[] = [];
  const held: JobAction[] = [];
  for (const action of actions) {
    if (!sendsRequest(job, action) || markedSending(job, action)) {
      allowed.push(action);
      continue;
    }
    const price = sendPriceUsd(job, action);
    if (mayPayUnderCeiling(committed, price, ceiling)) {
      committed += price;
      allowed.push(action);
    } else {
      held.push(action);
    }
  }
  return { allowed, held };
}

export const stuckAtCeiling = (
  job: VideoJob,
  pass: CeilingPass,
  busyNow: ReadonlySet<string>,
): boolean =>
  pass.held.length > 0 &&
  pass.allowed.length === 0 &&
  busyNow.size === 0 &&
  job.status === "running" &&
  sentRequests(job).length === 0;

export function mayStartSend(
  job: VideoJob,
  step: JobStep,
  others: readonly SendUnderway[],
): boolean {
  if (job.ceilingUsd === undefined) return true;
  return mayPayUnderCeiling(
    committedUsd(job) + underwayUsd(job, others),
    stepPriceUsd(job, step),
    job.ceilingUsd,
  );
}

export function refusedAtCeiling(job: VideoJob, step: JobStep): VideoJob {
  if (!("frame" in step)) return job;
  return {
    ...job,
    frames: job.frames.map((f) => (f.id === step.frame ? { ...f, paidNeeded: true } : f)),
  };
}

export function redoFits(
  redone: VideoJob,
  step: JobStep,
  underway: readonly SendUnderway[],
): boolean {
  if (redone.ceilingUsd === undefined) return true;
  return mayPayUnderCeiling(
    committedUsd(redone) + underwayUsd(redone, underway),
    stepPriceUsd(redone, step),
    redone.ceilingUsd,
  );
}

export function heardWithinCeiling(
  job: VideoJob,
  id: string,
  resultUrl: string,
  heard: Parameters<typeof segmentHeard>[3],
  underway: readonly SendUnderway[],
): VideoJob {
  const next = segmentHeard(job, id, resultUrl, heard);
  if (!heard.cutOff || redoFits(next, { segment: id }, underway)) return next;
  return segmentHeard(job, id, resultUrl, heard, false);
}

export function shortfallUsd(job: VideoJob): number {
  if (job.ceilingUsd === undefined) return 0;
  return Math.max(0, committedUsd(job) + (costToFinishUsd(job) ?? 0) - job.ceilingUsd);
}

const centsUp = (usd: number) => Math.ceil(usd * 100 - 1e-9) / 100;

export const cannotGoOnUnderCeiling = (job: VideoJob) =>
  job.ceilingUsd !== undefined &&
  !job.atCeiling &&
  job.status !== "running" &&
  job.status !== "waiting" &&
  job.status !== "done" &&
  !mayPayUnderCeiling(committedUsd(job), costToFinishUsd(job) ?? 0, job.ceilingUsd);

export function ceilingWait(job: VideoJob): AtCeiling | undefined {
  if (job.atCeiling) return job.atCeiling;
  if (!cannotGoOnUnderCeiling(job)) return undefined;
  return { neededUsd: centsUp(shortfallUsd(job)), at: job.updatedAt };
}

export function heldBeforeGoingOn(job: VideoJob): VideoJob {
  const wait = ceilingWait(job);
  return wait && !job.atCeiling ? { ...job, atCeiling: wait } : job;
}

export function neededToGoOnUsd(job: VideoJob, held: readonly JobAction[]): number {
  if (job.ceilingUsd === undefined || !held.length) return 0;
  const room = job.ceilingUsd - committedUsd(job);
  const cheapestHeld = Math.min(...held.map((action) => sendPriceUsd(job, action)));
  return centsUp(Math.max(shortfallUsd(job), cheapestHeld - room));
}

export function heldAtCeiling(job: VideoJob, held: readonly JobAction[], now: string): VideoJob {
  const stopped = stopJob(job, now);
  if (stopped === job || !held.length) return job;
  return { ...stopped, atCeiling: { neededUsd: neededToGoOnUsd(job, held), at: now } };
}

export function continuedPastCeiling(job: VideoJob, now: string): VideoJob {
  const held = job.atCeiling;
  if (!held || job.ceilingUsd === undefined) return job;
  const { atCeiling: _, ...rest } = job;
  return resumeJob({ ...rest, ceilingUsd: job.ceilingUsd + held.neededUsd }, now);
}

export function stoppedAtCeiling(job: VideoJob): VideoJob {
  if (!job.atCeiling) return job;
  const { atCeiling: _, ...rest } = job;
  return rest;
}

export const raisedForWorkByHand = (job: VideoJob, priceUsd: number): VideoJob =>
  job.ceilingUsd === undefined
    ? job
    : { ...job, ceilingUsd: Math.max(job.ceilingUsd, committedUsd(job) + priceUsd) };
