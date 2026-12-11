import { imageModel, type PicturePrice, picturePrice, TYPICAL_REFERENCES } from "../image-models";
import { ROUTE_LABEL, type Route } from "../live-plan";
import { shotAskedSec, shotModelOf } from "../model-requests";
import { stagedWithoutPlace } from "../series-place";
import { type JobSound, type SoundAsk, soundInFlight, soundToSend } from "../sound";
import { soundUsd } from "../sound-models";
import { requestKept } from "../speech";
import {
  frameFor,
  frameModelId,
  isGenerated,
  type JobFrame,
  type JobShot,
  jobSoundCues,
  jobSoundSource,
  madeByProvider,
  plannedFrame,
  soundModelOf,
  stopsForPreview,
  type VideoJob,
} from "../video-job";
import { motionUsdPerSec } from "../video-models";
import { STEP } from "./charges";
import { type ClipRates, NO_MEASURED_RATES } from "./clip-rates";
import { SCENE_PICTURES, SPEAKING_SCENES } from "./group-names";
import { COST_PARTS } from "./parts";
import { placePictureToMake, placePictureUsd } from "./place-picture-cost";
import { VOICE_SAMPLE_USD } from "./rates";
import { voiceFilesToMake, voicesToMakeUsd } from "./voice-cost";

export function shotEstimateUsd(job: VideoJob, shot: JobShot, rates: ClipRates): number {
  const model = madeByProvider(shot) ? shotModelOf(job, shot) : null;
  const asked = model && shotAskedSec(job, shot);
  return model && asked ? asked * motionUsdPerSec(model, rates) : 0;
}

type PricedJob = Pick<VideoJob, "models" | "live">;

export function frameReferences(job: PricedJob, frame: JobFrame): number | null {
  const drawnFromItsKeyframe = plannedFrame(job, frame) && frame.kind !== "product";
  const keyframe = drawnFromItsKeyframe
    ? job.live?.plan.keyframes.find((k) => k.id === frame.keyframe)
    : undefined;
  const count = keyframe?.references.length ?? 0;
  if (count === 0) return null;
  return Math.min(count, imageModel(frameModelId(job, frame)).maxReferences);
}

export const framePrice = (job: PricedJob, frame: JobFrame): PicturePrice =>
  picturePrice(frameModelId(job, frame), frameReferences(job, frame) ?? TYPICAL_REFERENCES);

export const frameUsd = (job: PricedJob, frame: JobFrame): number => framePrice(job, frame).usd;

export const soundAskUsd = (
  job: Pick<VideoJob, "models">,
  sound: Pick<SoundAsk, "seconds"> & Pick<JobSound, "model">,
) => soundUsd(soundModelOf(job, sound), sound.seconds);

const soundsUsd = (job: VideoJob, sounds: readonly (SoundAsk | JobSound)[]) =>
  sounds.reduce((n, s) => n + soundAskUsd(job, s), 0);

export const takenFromMaterial = (frame: JobFrame) =>
  Boolean(frame.materialFile) && !frame.fresh && !frame.file && !frame.firstTake;

export const replaysMaterialClip = (job: VideoJob, shot: JobShot) =>
  Boolean(shot.materialClip) && shot.state !== "done" && !frameFor(job, shot)?.fresh;

export const shotToMakeUsd = (job: VideoJob, shot: JobShot, rates: ClipRates) =>
  replaysMaterialClip(job, shot) ? 0 : shotEstimateUsd(job, shot, rates);

export const framesToMake = (job: VideoJob) =>
  job.frames.filter((f) => !f.file && !takenFromMaterial(f) && isGenerated(job));

const plannedOrMadeSounds = (job: VideoJob): (SoundAsk | JobSound)[] =>
  job.sounds ?? (job.dialogue ? [] : jobSoundSource(job).asks(jobSoundCues(job)));

const isJobSound = (s: SoundAsk | JobSound): s is JobSound => "attempts" in s;

const soundsToMakeUsd = (job: VideoJob) =>
  soundsUsd(
    job,
    plannedOrMadeSounds(job).filter((s) => !isJobSound(s) || soundToSend(s)),
  );

const soundsInFlightUsd = (job: VideoJob) =>
  soundsUsd(
    job,
    (job.sounds ?? []).filter((s) => soundInFlight(s) && !s.resultUrl),
  );

const framesUsd = (job: VideoJob, frames: readonly JobFrame[]) =>
  frames.reduce((n, f) => n + frameUsd(job, f), 0);

const stillsToMakeUsd = (job: VideoJob) =>
  framesUsd(
    job,
    framesToMake(job).filter((f) => !f.requestId),
  );

export function inFlightUsd(job: VideoJob, rates: ClipRates): number {
  return (
    job.shots
      .filter((s) => s.state === "rendering" && !s.resultUrl)
      .reduce((n, s) => n + shotEstimateUsd(job, s, rates), 0) +
    framesUsd(
      job,
      framesToMake(job).filter((f) => f.requestId && !f.resultUrl),
    ) +
    soundsInFlightUsd(job) +
    COST_PARTS.reduce((n, p) => n + p.inFlightUsd(job, rates), 0)
  );
}

export function costToFinishUsd(job: VideoJob, rates: ClipRates): number | null {
  if (!job.plan) return null;
  const shots = job.shots
    .filter((s) => s.state !== "done" && s.state !== "rendering" && !requestKept(s))
    .reduce((n, s) => n + shotToMakeUsd(job, s, rates), 0);
  return (
    stillsToMakeUsd(job) +
    shots +
    soundsToMakeUsd(job) +
    COST_PARTS.reduce((n, p) => n + p.toMakeUsd(job, rates), 0)
  );
}

export const costToPreviewUsd = (job: VideoJob): number | null =>
  job.plan ? stillsToMakeUsd(job) + voicesToMakeUsd(job) : null;

export const holdPriceUsd = (job: VideoJob, rates: ClipRates): number =>
  (stopsForPreview(job) ? costToPreviewUsd(job) : costToFinishUsd(job, rates)) ?? 0;

export const stagedToMake = (job: VideoJob | null | undefined): job is VideoJob =>
  Boolean(job?.plan && !job.planning && !stagedWithoutPlace(job));

export function batchToMake(
  jobs: readonly (VideoJob | null | undefined)[],
  rates: ClipRates,
): {
  count: number;
  usd: number;
} {
  const staged = jobs.filter(stagedToMake);
  const voiceFiles = staged.flatMap(voiceFilesToMake);
  const sharedVoicesUsd = (voiceFiles.length - new Set(voiceFiles).size) * VOICE_SAMPLE_USD;
  const newPlaces = staged.filter(placePictureToMake).map((j) => j.placeId);
  const sharedPlacesUsd = (newPlaces.length - new Set(newPlaces).size) * placePictureUsd();
  return {
    count: staged.length,
    usd:
      staged.reduce((n, j) => n + (costToFinishUsd(j, rates) ?? 0), 0) -
      sharedVoicesUsd -
      sharedPlacesUsd,
  };
}

export function stillToPayUsd(job: VideoJob, rates: ClipRates): number | null {
  const finish = costToFinishUsd(job, rates);
  return finish === null ? null : inFlightUsd(job, rates) + finish;
}

export interface PictureBreakdown extends PicturePrice {
  referencesKnown: boolean;
}

export interface StepEstimate {
  key: string;
  group: string;
  label: string;
  quantity: string;
  usd: number | null;
  picture?: PictureBreakdown;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

const madeWithoutCharge = (made: boolean, costUsd: number | null | undefined) =>
  made && costUsd === undefined;

const OLD_VOICE = "Giọng đọc";
const PAST_CUTOUT = "Tách nền sản phẩm";

const oldVoiceStep = (job: VideoJob): StepEstimate[] =>
  job.voiceCostUsd === undefined
    ? []
    : [
        {
          key: STEP.voice,
          group: OLD_VOICE,
          label: OLD_VOICE,
          quantity: "",
          usd: job.voiceCostUsd,
        },
      ];

function pictureBreakdown(job: VideoJob, frame: JobFrame): PictureBreakdown | undefined {
  const price = framePrice(job, frame);
  if (price.usdPerReference === 0) return undefined;
  return { ...price, referencesKnown: frameReferences(job, frame) !== null };
}

const pictureQuantity = (picture: PictureBreakdown | undefined) =>
  picture?.referencesKnown ? `1 ảnh, ${picture.references} ảnh tham chiếu` : "1 ảnh";

function frameSteps(job: VideoJob): StepEstimate[] {
  return job.frames.flatMap((f): StepEstimate[] => {
    const planned = Boolean(job.live && f.keyframe && !f.fallback);
    const generated = isGenerated(job);
    const free =
      !generated || takenFromMaterial(f) || madeWithoutCharge(Boolean(f.file), f.costUsd);
    const label =
      f.kind === "product" && !planned ? "Ảnh sản phẩm" : `Khung hình ${f.keyframe ?? f.id}`;
    const picture = free ? undefined : pictureBreakdown(job, f);
    const still: StepEstimate = {
      key: STEP.frame(f.id),
      group: label === "Ảnh sản phẩm" ? label : SCENE_PICTURES,
      label,
      quantity: generated ? pictureQuantity(picture) : "",
      usd: free ? 0 : frameUsd(job, f),
      ...(picture ? { picture } : {}),
    };
    if (f.cutoutCostUsd === undefined) return [still];
    return [
      {
        key: STEP.cutout(f.id),
        group: PAST_CUTOUT,
        label: PAST_CUTOUT,
        quantity: "",
        usd: f.cutoutCostUsd,
      },
      still,
    ];
  });
}

function shotQuantity(job: VideoJob, shot: JobShot): string {
  const asked = madeByProvider(shot) ? shotAskedSec(job, shot) : null;
  return asked ? `${asked} giây` : "";
}

const ROUTE_GROUP: Record<Route, string> = { ...ROUTE_LABEL, "lip-sync": SPEAKING_SCENES };

function shotSteps(job: VideoJob, rates: ClipRates): StepEstimate[] {
  return job.shots.map((shot) => {
    const route = shot.route ?? (madeByProvider(shot) ? "lip-sync" : "still-move");
    const shown = shot.fallback && route === "motion" ? "still-move" : route;
    return {
      key: STEP.shot(shot.index),
      group: ROUTE_GROUP[shown],
      label: `Cảnh ${shot.index + 1}: ${ROUTE_LABEL[shown]}`,
      quantity: shotQuantity(job, shot),
      usd: madeWithoutCharge(shot.state === "done", shot.costUsd)
        ? 0
        : shotToMakeUsd(job, shot, rates),
    };
  });
}

function soundSteps(job: VideoJob): StepEstimate[] {
  return plannedOrMadeSounds(job).flatMap((s): StepEstimate[] => {
    const made = isJobSound(s) ? s : null;
    if (made?.dropped && made.costUsd === undefined) return [];
    const ambience = s.role === "ambience";
    return [
      {
        key: STEP.sound(s.id),
        group: ambience ? "Âm thanh nền" : "Tiếng động",
        label: ambience ? "Âm thanh nền" : `Cảnh ${(s.shot ?? 0) + 1}: Tiếng động`,
        quantity: `${round1(s.seconds)} giây`,
        usd: madeWithoutCharge(Boolean(made?.file), made?.costUsd) ? 0 : soundAskUsd(job, s),
      },
    ];
  });
}

export const stepEstimates = (job: VideoJob, rates: ClipRates): StepEstimate[] => [
  ...oldVoiceStep(job),
  ...frameSteps(job),
  ...COST_PARTS.flatMap((p) => p.steps(job, rates)),
  ...shotSteps(job, rates),
  ...soundSteps(job),
];

export const unknownPriceSteps = (job: VideoJob) =>
  stepEstimates(job, NO_MEASURED_RATES).filter((s) => s.usd === null).length;

export interface FirstPass {
  at: string;
  usd: number;
  unknownSteps: number;
  groups: Record<string, number | null>;
  steps: Record<string, number | null>;
  pictures?: Record<string, PictureBreakdown>;
}

export function firstPassOf(job: VideoJob, at: string, rates: ClipRates): FirstPass {
  const steps = stepEstimates(job, rates);
  const groups: Record<string, number | null> = {};
  for (const s of steps) {
    const sum = groups[s.group];
    groups[s.group] = sum === null || s.usd === null ? null : (sum ?? 0) + s.usd;
  }
  return {
    at,
    usd: steps.reduce((n, s) => n + (s.usd ?? 0), 0),
    unknownSteps: steps.filter((s) => s.usd === null).length,
    groups,
    steps: Object.fromEntries(steps.map((s) => [s.key, s.usd])),
    pictures: Object.fromEntries(steps.flatMap((s) => (s.picture ? [[s.key, s.picture]] : []))),
  };
}

export const withFirstPass = (job: VideoJob, at: string, rates: ClipRates): VideoJob =>
  job.plan && !job.firstPass ? { ...job, firstPass: firstPassOf(job, at, rates) } : job;
