import { imageModel } from "../image-models";
import type { Script } from "../ipc";
import type { JobModels } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { soundModel, soundUsd } from "../sound-models";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { motionSide, unitUsdPerSec, videoModel } from "../video-models";
import type { Charge, ChargeKind } from "./charges";
import { costToFinishUsd, unknownPriceSteps } from "./estimate";

export const ROOM_ABOVE_ESTIMATE = 0.3;

export const TYPICAL_SHAPE_PER_PLANNED_SEC = {
  pictures: 0.42,
  speakingClipSec: 1.3,
  movingClipSec: 0.55,
  sounds: 0.16,
};

const SOUND_SEC_PRICED_PER_SOUND = 10;

export type PriceKind = keyof JobModels;

const PRICE_KINDS: readonly PriceKind[] = ["image", "speech", "motion", "sound"];

const KIND_OF_CHARGE: Record<ChargeKind, PriceKind> = {
  still: "image",
  cutout: "image",
  speech: "speech",
  voice: "speech",
  clip: "motion",
  motion: "motion",
  sound: "sound",
};

export function unitUsdOf(kind: PriceKind, models: JobModels): number {
  switch (kind) {
    case "image":
      return imageModel(models.image).fallbackUsd;
    case "speech":
      return unitUsdPerSec(videoModel(models.speech), "speech");
    case "motion":
      return motionSide(videoModel(models.motion)).usdPerSec;
    case "sound":
      return soundUsd(soundModel(models.sound), SOUND_SEC_PRICED_PER_SOUND);
  }
}

const TYPICAL_UNITS_PER_SEC: Record<PriceKind, number> = {
  image: TYPICAL_SHAPE_PER_PLANNED_SEC.pictures,
  speech: TYPICAL_SHAPE_PER_PLANNED_SEC.speakingClipSec,
  motion: TYPICAL_SHAPE_PER_PLANNED_SEC.movingClipSec,
  sound: TYPICAL_SHAPE_PER_PLANNED_SEC.sounds,
};

export const typicalUsdPerSecOf = (kind: PriceKind, models: JobModels): number =>
  TYPICAL_UNITS_PER_SEC[kind] * unitUsdOf(kind, models);

export const typicalUsdPerSec = (models: JobModels): number =>
  PRICE_KINDS.reduce((n, kind) => n + typicalUsdPerSecOf(kind, models), 0);

function firstCharges(charges: readonly Charge[]): Charge[] {
  const seen = new Set<string>();
  return charges.filter((charge) => {
    if (seen.has(charge.step)) return false;
    seen.add(charge.step);
    return true;
  });
}

export function firstPassByKind(job: VideoJob): Record<PriceKind, number> | null {
  if (job.status !== "done" || !job.charges?.length) return null;
  const byKind: Record<PriceKind, number> = { image: 0, speech: 0, motion: 0, sound: 0 };
  for (const charge of firstCharges(job.charges)) byKind[KIND_OF_CHARGE[charge.kind]] += charge.usd;
  return byKind;
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function paidPerSec(job: VideoJob): Record<PriceKind, number> | null {
  const planned = promisedSec(job);
  const paid = firstPassByKind(job);
  if (!planned || planned <= 0 || !paid) return null;
  return {
    image: paid.image / planned,
    speech: paid.speech / planned,
    motion: paid.motion / planned,
    sound: paid.sound / planned,
  };
}

export function learnedUsdPerSecOf(
  kind: PriceKind,
  models: JobModels,
  jobs: readonly VideoJob[],
): number | null {
  const perSec: number[] = [];
  for (const job of jobs) {
    if (job.models?.[kind] !== models[kind]) continue;
    const paid = paidPerSec(job);
    if (paid) perSec.push(paid[kind]);
  }
  return median(perSec);
}

export function shapeUsdPerSecOf(
  kind: PriceKind,
  models: JobModels,
  jobs: readonly VideoJob[],
): number | null {
  const perSec: number[] = [];
  for (const job of jobs) {
    const paid = paidPerSec(job);
    const unitThen = job.models && unitUsdOf(kind, job.models);
    if (paid && unitThen) perSec.push((paid[kind] / unitThen) * unitUsdOf(kind, models));
  }
  return median(perSec);
}

export interface MadeBefore {
  seriesJobs: readonly VideoJob[];
  allJobs: readonly VideoJob[];
}

const usdPerSecOf = (kind: PriceKind, models: JobModels, made: MadeBefore): number =>
  learnedUsdPerSecOf(kind, models, made.seriesJobs) ??
  shapeUsdPerSecOf(kind, models, made.seriesJobs) ??
  learnedUsdPerSecOf(kind, models, made.allJobs) ??
  typicalUsdPerSecOf(kind, models);

export type UsdPerSecByKind = Readonly<Record<PriceKind, number>>;

export interface Pricing {
  models: JobModels;
  perSec: UsdPerSecByKind;
}

export const pricingOf = (models: JobModels, made: MadeBefore): Pricing => ({
  models,
  perSec: {
    image: usdPerSecOf("image", models, made),
    speech: usdPerSecOf("speech", models, made),
    motion: usdPerSecOf("motion", models, made),
    sound: usdPerSecOf("sound", models, made),
  },
});

export const usdPerSec = (models: JobModels, made: MadeBefore): number => {
  const { perSec } = pricingOf(models, made);
  return PRICE_KINDS.reduce((n, kind) => n + perSec[kind], 0);
};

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
  usdOfSeconds: (seconds: number) => number;
  seriesTargetSec: number;
  seriesPlaceId: string | null;
}

export function orderPrice({
  scripts,
  jobOf,
  usdOfSeconds,
  seriesTargetSec,
  seriesPlaceId,
}: OrderPriceInput): OrderPrice {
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
            usd: usdOfSeconds(scriptSeconds(script, seriesTargetSec)),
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
