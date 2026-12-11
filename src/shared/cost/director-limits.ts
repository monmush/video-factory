import { imageModel } from "../image-models";
import type { JobModels } from "../models";
import type { DirectorLimits, VideoJob } from "../video-job";
import {
  type Pricing,
  TYPICAL_SHAPE_PER_PLANNED_SEC,
  typicalReadingUsdPerSec,
  unitUsdOf,
} from "./before-staging";
import type { ClipRates } from "./clip-rates";
import { costToFinishUsd, frameUsd, shotToMakeUsd, takenFromMaterial } from "./estimate";

const FEWEST_PICTURES = 1;

export const SHARE_OF_FULL_VIDEO_KEPT_UNDER_BUDGET = 0.5;

const keptUnderBudget = (full: number) => full * SHARE_OF_FULL_VIDEO_KEPT_UNDER_BUDGET;

const motionUnitUsd = (models: JobModels, rates: ClipRates) => unitUsdOf("motion", models, rates);

export function limitsFromBudget(
  models: JobModels,
  promisedSec: number,
  budgetUsd: number,
  rates: ClipRates,
  speaks = true,
): DirectorLimits {
  const shape = TYPICAL_SHAPE_PER_PLANNED_SEC;
  const pictureUsd = unitUsdOf("image", models, rates);
  const speakingUsd = speaks
    ? promisedSec * shape.speakingClipSec * unitUsdOf("speech", models, rates)
    : 0;
  const fixedUsd =
    speakingUsd +
    promisedSec * shape.sounds * unitUsdOf("sound", models, rates) +
    promisedSec * typicalReadingUsdPerSec(speaks);
  const room = Math.max(0, budgetUsd - fixedUsd);
  const motionUsd = motionUnitUsd(models, rates);
  const fullPictures = Math.ceil(promisedSec * shape.pictures);
  const fewestMovingSec = Math.ceil(keptUnderBudget(promisedSec * shape.movingClipSec));
  const pictures = Math.max(
    FEWEST_PICTURES,
    Math.ceil(keptUnderBudget(fullPictures)),
    Math.min(fullPictures, Math.floor((room - fewestMovingSec * motionUsd) / pictureUsd)),
  );
  const movingSec = Math.max(
    fewestMovingSec,
    Math.floor((room - pictures * pictureUsd) / motionUsd),
  );
  return { pictures, movingSec };
}

const movingShots = (job: VideoJob) => job.shots.filter((s) => s.route === "motion");

const stagedPictures = (job: VideoJob) => job.frames.filter((f) => !takenFromMaterial(f));

export function tighterLimits(
  job: VideoJob,
  models: JobModels,
  budgetUsd: number,
  rates: ClipRates,
): DirectorLimits {
  const over = Math.max(0, (costToFinishUsd(job, rates) ?? 0) - budgetUsd);
  const unit = motionUnitUsd(models, rates);
  const movingUsd = movingShots(job).reduce((n, s) => n + shotToMakeUsd(job, s, rates), 0);
  const movingSec = Math.round(movingUsd / unit);
  const cutSec = Math.min(movingSec, Math.ceil(over / unit));
  const left = over - cutSec * unit;
  const pictures = stagedPictures(job);
  const pictureUsd = pictures[0]
    ? frameUsd(job, pictures[0])
    : imageModel(models.image).fallbackUsd;
  const cutPictures = left > 0 ? Math.ceil(left / pictureUsd) : 0;
  return {
    pictures: Math.max(FEWEST_PICTURES, pictures.length - cutPictures),
    movingSec: movingSec - cutSec,
  };
}

const withoutBudgetUsd = ({ perSec }: Pricing, seconds: number) =>
  seconds * (perSec.image + perSec.speech + perSec.motion + perSec.sound + perSec.reading);

const limitedUsd = (fullUsd: number, limitUsd: number) =>
  Math.max(keptUnderBudget(fullUsd), Math.min(fullUsd, limitUsd));

export function priceBeforeStagingUsd(
  pricing: Pricing,
  seconds: number,
  budgetUsd?: number,
): number {
  if (budgetUsd === undefined || !Number.isFinite(budgetUsd)) {
    return withoutBudgetUsd(pricing, seconds);
  }
  const { models, perSec, speaks, rates } = pricing;
  const limits = limitsFromBudget(models, seconds, budgetUsd, rates, speaks);
  const pictures = limitedUsd(
    seconds * perSec.image,
    limits.pictures * unitUsdOf("image", models, rates),
  );
  const moving = limitedUsd(
    seconds * perSec.motion,
    limits.movingSec * motionUnitUsd(models, rates),
  );
  return seconds * (perSec.speech + perSec.sound + perSec.reading) + pictures + moving;
}
