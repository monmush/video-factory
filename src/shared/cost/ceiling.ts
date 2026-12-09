import { segmentEstimateUsd } from "../model-requests";
import { type JobAction, resumeJob, stopJob, type VideoJob } from "../video-job";
import { sendsRequest } from "../video-queue";
import { mayPayUnderCeiling } from "./budget";
import { spentUsd } from "./charges";
import { costToFinishUsd, frameUsd, inFlightUsd, shotToMakeUsd, soundAskUsd } from "./estimate";
import { VOICE_SAMPLE_USD } from "./rates";
import { swapEstimateUsd } from "./swap-cost";

export const committedUsd = (job: VideoJob) => spentUsd(job) + inFlightUsd(job);

export function sendPriceUsd(job: VideoJob, action: JobAction): number {
  switch (action.kind) {
    case "frame": {
      const frame = job.frames.find((f) => f.id === action.frame);
      return frame ? frameUsd(job, frame) : 0;
    }
    case "submit-shot": {
      const shot = job.shots.find((s) => s.index === action.index);
      return shot ? shotToMakeUsd(job, shot) : 0;
    }
    case "submit-segment": {
      const segment = job.segments?.find((s) => s.id === action.segment);
      return (segment && segmentEstimateUsd(job, segment)) ?? 0;
    }
    case "submit-swap": {
      const segment = job.segments?.find((s) => s.id === action.segment);
      return segment ? swapEstimateUsd(job, segment) : 0;
    }
    case "submit-sound": {
      const sound = job.sounds?.find((s) => s.id === action.sound);
      return sound ? soundAskUsd(job, sound) : 0;
    }
    case "submit-voice":
      return VOICE_SAMPLE_USD;
    default:
      return 0;
  }
}

export interface CeilingPass {
  allowed: JobAction[];
  held: JobAction[];
}

export function withinCeiling(
  job: VideoJob,
  actions: readonly JobAction[],
  underwayUsd = 0,
): CeilingPass {
  const ceiling = job.ceilingUsd;
  if (ceiling === undefined) return { allowed: [...actions], held: [] };
  let committed = committedUsd(job) + underwayUsd;
  const allowed: JobAction[] = [];
  const held: JobAction[] = [];
  for (const action of actions) {
    if (!sendsRequest(job, action)) {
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

export const redoFitsCeiling = (job: VideoJob, redoUsd: number) =>
  job.ceilingUsd === undefined || mayPayUnderCeiling(committedUsd(job), redoUsd, job.ceilingUsd);

export function shortfallUsd(job: VideoJob): number {
  if (job.ceilingUsd === undefined) return 0;
  return Math.max(0, committedUsd(job) + (costToFinishUsd(job) ?? 0) - job.ceilingUsd);
}

export function heldAtCeiling(job: VideoJob, now: string): VideoJob {
  const stopped = stopJob(job, now);
  if (stopped === job) return job;
  return { ...stopped, atCeiling: { neededUsd: shortfallUsd(job), at: now } };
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
