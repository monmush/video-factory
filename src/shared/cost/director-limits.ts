import { imageModel } from "../image-models";
import type { JobModels } from "../models";
import type { DirectorLimits, VideoJob } from "../video-job";
import {
  type Pricing,
  TYPICAL_SHAPE_PER_PLANNED_SEC,
  typicalReadingUsdPerSec,
  unitUsdOf,
} from "./before-staging";
import { costToFinishUsd, frameUsd, shotToMakeUsd, takenFromMaterial } from "./estimate";

const FEWEST_PICTURES = 1;

const motionUnitUsd = (models: JobModels) => unitUsdOf("motion", models);

export function limitsFromBudget(
  models: JobModels,
  promisedSec: number,
  budgetUsd: number,
  speaks = true,
): DirectorLimits {
  const shape = TYPICAL_SHAPE_PER_PLANNED_SEC;
  const pictureUsd = unitUsdOf("image", models);
  const speakingUsd = speaks
    ? promisedSec * shape.speakingClipSec * unitUsdOf("speech", models)
    : 0;
  const fixedUsd =
    speakingUsd +
    promisedSec * shape.sounds * unitUsdOf("sound", models) +
    promisedSec * typicalReadingUsdPerSec(speaks);
  const room = Math.max(0, budgetUsd - fixedUsd);
  const pictures = Math.max(
    FEWEST_PICTURES,
    Math.min(Math.ceil(promisedSec * shape.pictures), Math.floor(room / pictureUsd)),
  );
  const movingSec = Math.max(0, Math.floor((room - pictures * pictureUsd) / motionUnitUsd(models)));
  return { pictures, movingSec };
}

const movingShots = (job: VideoJob) => job.shots.filter((s) => s.route === "motion");

const stagedPictures = (job: VideoJob) => job.frames.filter((f) => !takenFromMaterial(f));

export function tighterLimits(job: VideoJob, models: JobModels, budgetUsd: number): DirectorLimits {
  const over = Math.max(0, (costToFinishUsd(job) ?? 0) - budgetUsd);
  const unit = motionUnitUsd(models);
  const movingUsd = movingShots(job).reduce((n, s) => n + shotToMakeUsd(job, s), 0);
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

export function priceBeforeStagingUsd(
  pricing: Pricing,
  seconds: number,
  budgetUsd?: number,
): number {
  if (budgetUsd === undefined || !Number.isFinite(budgetUsd)) {
    return withoutBudgetUsd(pricing, seconds);
  }
  const { models, perSec, speaks } = pricing;
  const limits = limitsFromBudget(models, seconds, budgetUsd, speaks);
  const pictures = Math.min(seconds * perSec.image, limits.pictures * unitUsdOf("image", models));
  const moving = Math.min(seconds * perSec.motion, limits.movingSec * motionUnitUsd(models));
  return seconds * (perSec.speech + perSec.sound + perSec.reading) + pictures + moving;
}
