import { videoUntouched } from "../edit-in-place";
import { imageModel } from "../image-models";
import type { Script } from "../ipc";
import { type JobModels, sameModels } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { soundModel, soundUsd } from "../sound-models";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { motionSide, speechSide, videoModel } from "../video-models";
import { costToFinishUsd, stagedToMake, unknownPriceSteps } from "./estimate";

export const ROOM_ABOVE_ESTIMATE = 0.3;

const TYPICAL_SHAPE_PER_PLANNED_SEC = {
  pictures: 0.38,
  speakingClipSec: 2.7,
  movingClipSec: 1.0,
  sounds: 0.16,
};

const SOUND_SEC_PRICED_PER_SOUND = 10;

export function typicalUsdPerSec(models: JobModels): number {
  const shape = TYPICAL_SHAPE_PER_PLANNED_SEC;
  return (
    shape.pictures * imageModel(models.image).fallbackUsd +
    shape.speakingClipSec * speechSide(videoModel(models.speech)).usdPerSec +
    shape.movingClipSec * motionSide(videoModel(models.motion)).usdPerSec +
    shape.sounds * soundUsd(soundModel(models.sound), SOUND_SEC_PRICED_PER_SOUND)
  );
}

const firstEstimateUsd = (job: VideoJob): number | null =>
  job.firstPass?.usd ?? (stagedToMake(job) && videoUntouched(job) ? costToFinishUsd(job) : null);

export function seriesUsdPerSec(models: JobModels, seriesJobs: readonly VideoJob[]): number | null {
  let usd = 0;
  let seconds = 0;
  for (const job of seriesJobs) {
    const planned = promisedSec(job);
    const estimate = firstEstimateUsd(job);
    if (!planned || estimate === null || !sameModels(job.models, models)) continue;
    usd += estimate;
    seconds += planned;
  }
  return seconds > 0 ? usd / seconds : null;
}

export interface OrderLine {
  scriptId: string;
  usd: number;
  staged: boolean;
}

export interface OrderPrice {
  lines: OrderLine[];
  unpriced: string[];
  estimateUsd: number;
  maxUsd: number;
  exact: boolean;
}

export interface OrderPriceInput {
  scripts: readonly Script[];
  jobOf: (scriptId: string) => VideoJob | null | undefined;
  models: JobModels;
  seriesTargetSec: number;
  seriesJobs: readonly VideoJob[];
  seriesPlaceId: string | null;
}

export function orderPrice({
  scripts,
  jobOf,
  models,
  seriesTargetSec,
  seriesJobs,
  seriesPlaceId,
}: OrderPriceInput): OrderPrice {
  const perSec = seriesUsdPerSec(models, seriesJobs) ?? typicalUsdPerSec(models);
  const unpricedNow = (script: Script) => {
    const job = jobOf(script.id);
    return readyToMake(job, script, seriesPlaceId) && unknownPriceSteps(job) > 0;
  };
  const lines = scripts
    .filter((s) => !unpricedNow(s))
    .map((script): OrderLine => {
      const job = jobOf(script.id);
      return readyToMake(job, script, seriesPlaceId)
        ? { scriptId: script.id, usd: costToFinishUsd(job) ?? 0, staged: true }
        : {
            scriptId: script.id,
            usd: scriptSeconds(script, seriesTargetSec) * perSec,
            staged: false,
          };
    });
  const estimateUsd = lines.reduce((n, l) => n + l.usd, 0);
  const exact = lines.every((l) => l.staged);
  return {
    lines,
    unpriced: scripts.filter(unpricedNow).map((s) => s.id),
    estimateUsd,
    maxUsd: exact ? estimateUsd : estimateUsd * (1 + ROOM_ABOVE_ESTIMATE),
    exact,
  };
}
