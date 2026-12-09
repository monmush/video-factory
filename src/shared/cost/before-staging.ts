import { videoUntouched } from "../edit-in-place";
import { imageModel } from "../image-models";
import type { Script } from "../ipc";
import { type JobModels, sameModels } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { soundModel, soundUsd } from "../sound-models";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { motionSide, unitUsdPerSec, videoModel } from "../video-models";
import type { Charge } from "./charges";
import { costToFinishUsd, stagedToMake, unknownPriceSteps } from "./estimate";

export const ROOM_ABOVE_ESTIMATE = 0.3;

export const TYPICAL_SHAPE_PER_PLANNED_SEC = {
  pictures: 0.42,
  speakingClipSec: 1.3,
  movingClipSec: 0.55,
  sounds: 0.16,
};

const SOUND_SEC_PRICED_PER_SOUND = 10;

export function typicalUsdPerSec(models: JobModels): number {
  const shape = TYPICAL_SHAPE_PER_PLANNED_SEC;
  return (
    shape.pictures * imageModel(models.image).fallbackUsd +
    shape.speakingClipSec * unitUsdPerSec(videoModel(models.speech), "speech") +
    shape.movingClipSec * motionSide(videoModel(models.motion)).usdPerSec +
    shape.sounds * soundUsd(soundModel(models.sound), SOUND_SEC_PRICED_PER_SOUND)
  );
}

function firstChargesUsd(charges: readonly Charge[]): number {
  const seen = new Set<string>();
  let usd = 0;
  for (const charge of charges) {
    if (seen.has(charge.step)) continue;
    seen.add(charge.step);
    usd += charge.usd;
  }
  return usd;
}

export const firstPassPaidUsd = (job: VideoJob): number | null =>
  job.status === "done" && job.charges?.length
    ? firstChargesUsd(job.charges)
    : (job.firstPass?.usd ??
      (stagedToMake(job) && videoUntouched(job) ? costToFinishUsd(job) : null));

export function seriesUsdPerSec(models: JobModels, seriesJobs: readonly VideoJob[]): number | null {
  let usd = 0;
  let seconds = 0;
  for (const job of seriesJobs) {
    const planned = promisedSec(job);
    if (!planned || !sameModels(job.models, models)) continue;
    const paid = firstPassPaidUsd(job);
    if (paid === null) continue;
    usd += paid;
    seconds += planned;
  }
  return seconds > 0 ? usd / seconds : null;
}

export interface MadeBefore {
  seriesJobs: readonly VideoJob[];
  allJobs: readonly VideoJob[];
}

export const usdPerSec = (models: JobModels, made: MadeBefore): number =>
  seriesUsdPerSec(models, made.seriesJobs) ??
  seriesUsdPerSec(models, made.allJobs) ??
  typicalUsdPerSec(models);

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
  made: MadeBefore;
  seriesPlaceId: string | null;
}

export function orderPrice({
  scripts,
  jobOf,
  models,
  seriesTargetSec,
  made,
  seriesPlaceId,
}: OrderPriceInput): OrderPrice {
  const perSec = usdPerSec(models, made);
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
