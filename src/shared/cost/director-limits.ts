import { imageModel } from "../image-models";
import type { JobModels } from "../models";
import { soundModel, soundUsd } from "../sound-models";
import type { DirectorLimits, VideoJob } from "../video-job";
import { motionSide, unitUsdPerSec, videoModel } from "../video-models";
import { TYPICAL_SHAPE_PER_PLANNED_SEC } from "./before-staging";
import { costToFinishUsd, frameUsd, shotToMakeUsd, takenFromMaterial } from "./estimate";

const FEWEST_PICTURES = 1;
const SOUND_SEC_PRICED_PER_SOUND = 10;

const motionUnitUsd = (models: JobModels) => motionSide(videoModel(models.motion)).usdPerSec;

export function limitsFromBudget(
  models: JobModels,
  promisedSec: number,
  budgetUsd: number,
): DirectorLimits {
  const shape = TYPICAL_SHAPE_PER_PLANNED_SEC;
  const pictureUsd = imageModel(models.image).fallbackUsd;
  const fixedUsd =
    promisedSec * shape.speakingClipSec * unitUsdPerSec(videoModel(models.speech), "speech") +
    promisedSec * shape.sounds * soundUsd(soundModel(models.sound), SOUND_SEC_PRICED_PER_SOUND);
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
