import type { Script } from "../ipc";
import { type JobModels, MODEL_KIND_ORDER, type ModelKind, unitPrice } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import type { SeriesPlaces } from "../series-place";
import { soundModel, soundUsd } from "../sound-models";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { VOICE_MODELS } from "../voice-models";
import type { Charge } from "./charges";
import { clipRatesOf } from "./clip-bills";
import { type ClipRates, median } from "./clip-rates";
import { costToFinishUsd, unknownPriceSteps } from "./estimate";
import { spokenTextUsd } from "./rates";
import { swapStep } from "./swap-cost";

export const ROOM_ABOVE_ESTIMATE = 0.3;

export const TYPICAL_SHAPE_PER_PLANNED_SEC = {
  pictures: 0.42,
  speakingClipSec: 1.3,
  movingClipSec: 0.55,
  sounds: 0.16,
};

const SOUND_SEC_PRICED_PER_SOUND = 10;

const TYPICAL_READ_CHARS_PER_SEC = 16;

export type PriceKind = ModelKind | "reading";

const PRICE_KINDS: readonly PriceKind[] = [...MODEL_KIND_ORDER, "reading"];

const SWAPPED_VOICE = swapStep("");

function kindOfCharge(charge: Pick<Charge, "kind" | "step">): PriceKind {
  switch (charge.kind) {
    case "still":
    case "cutout":
      return "image";
    case "speech":
      return "speech";
    case "voice":
      return charge.step.startsWith(SWAPPED_VOICE) ? "speech" : "reading";
    case "clip":
    case "motion":
      return "motion";
    case "sound":
      return "sound";
  }
}

export const SPEAKING_KINDS: readonly ModelKind[] = MODEL_KIND_ORDER;

export const READ_ONLY_KINDS: readonly ModelKind[] = MODEL_KIND_ORDER.filter((k) => k !== "speech");

export const kindsMade = (speaks: boolean): readonly ModelKind[] =>
  speaks ? SPEAKING_KINDS : READ_ONLY_KINDS;

export function unitUsdOf(kind: ModelKind, models: JobModels, rates: ClipRates): number {
  switch (kind) {
    case "image":
    case "speech":
    case "motion":
      return unitPrice(kind, models[kind], rates).usd;
    case "sound":
      return soundUsd(soundModel(models.sound), SOUND_SEC_PRICED_PER_SOUND);
  }
}

const TYPICAL_UNITS_PER_SEC: Record<ModelKind, number> = {
  image: TYPICAL_SHAPE_PER_PLANNED_SEC.pictures,
  speech: TYPICAL_SHAPE_PER_PLANNED_SEC.speakingClipSec,
  motion: TYPICAL_SHAPE_PER_PLANNED_SEC.movingClipSec,
  sound: TYPICAL_SHAPE_PER_PLANNED_SEC.sounds,
};

const DEAREST_READING_USD_PER_SEC = Math.max(
  ...VOICE_MODELS.map((m) => spokenTextUsd(m.endpoint, "x".repeat(TYPICAL_READ_CHARS_PER_SEC))),
);

export const typicalUsdPerSecOf = (kind: ModelKind, models: JobModels, rates: ClipRates): number =>
  TYPICAL_UNITS_PER_SEC[kind] * unitUsdOf(kind, models, rates);

export const typicalReadingUsdPerSec = (speaks: boolean) =>
  speaks ? 0 : DEAREST_READING_USD_PER_SEC;

export const typicalUsdPerSec = (models: JobModels, rates: ClipRates, speaks = true): number =>
  kindsMade(speaks).reduce((n, kind) => n + typicalUsdPerSecOf(kind, models, rates), 0) +
  typicalReadingUsdPerSec(speaks);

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
  const byKind: Record<PriceKind, number> = {
    image: 0,
    speech: 0,
    motion: 0,
    sound: 0,
    reading: 0,
  };
  for (const charge of firstCharges(job.charges)) byKind[kindOfCharge(charge)] += charge.usd;
  return byKind;
}

function paidPerSec(job: VideoJob): Record<PriceKind, number> | null {
  const planned = promisedSec(job);
  const paid = firstPassByKind(job);
  if (!planned || planned <= 0 || !paid) return null;
  const perSec = { ...paid };
  for (const kind of PRICE_KINDS) perSec[kind] = paid[kind] / planned;
  return perSec;
}

const sameMaking = (speaks: boolean) => (job: VideoJob) => !job.speechReadOnly === speaks;

export function learnedUsdPerSecOf(
  kind: ModelKind,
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
  kind: ModelKind,
  models: JobModels,
  jobs: readonly VideoJob[],
  rates: ClipRates,
): number | null {
  const perSec: number[] = [];
  for (const job of jobs) {
    const paid = paidPerSec(job);
    const unitThen = job.models && unitUsdOf(kind, job.models, rates);
    if (paid && unitThen) perSec.push((paid[kind] / unitThen) * unitUsdOf(kind, models, rates));
  }
  return median(perSec);
}

function learnedReadingUsdPerSec(jobs: readonly VideoJob[]): number | null {
  const perSec: number[] = [];
  for (const job of jobs) {
    const paid = paidPerSec(job);
    if (paid) perSec.push(paid.reading);
  }
  return median(perSec);
}

export interface MadeBefore {
  seriesJobs: readonly VideoJob[];
  allJobs: readonly VideoJob[];
  rates: ClipRates;
}

export const madeBefore = (
  seriesJobs: readonly VideoJob[],
  allJobs: readonly VideoJob[],
): MadeBefore => ({ seriesJobs, allJobs, rates: clipRatesOf(allJobs) });

const madeTheSameWay = (made: MadeBefore, speaks: boolean): MadeBefore => ({
  seriesJobs: made.seriesJobs.filter(sameMaking(speaks)),
  allJobs: made.allJobs.filter(sameMaking(speaks)),
  rates: made.rates,
});

const usdPerSecOf = (kind: ModelKind, models: JobModels, made: MadeBefore): number =>
  learnedUsdPerSecOf(kind, models, made.seriesJobs) ??
  shapeUsdPerSecOf(kind, models, made.seriesJobs, made.rates) ??
  learnedUsdPerSecOf(kind, models, made.allJobs) ??
  typicalUsdPerSecOf(kind, models, made.rates);

const readingUsdPerSecOf = (made: MadeBefore, speaks: boolean): number =>
  learnedReadingUsdPerSec(made.seriesJobs) ??
  learnedReadingUsdPerSec(made.allJobs) ??
  typicalReadingUsdPerSec(speaks);

export type UsdPerSecByKind = Readonly<Record<PriceKind, number>>;

export interface Pricing {
  models: JobModels;
  speaks: boolean;
  perSec: UsdPerSecByKind;
  rates: ClipRates;
}

export const kindUsdPerSec = (
  kind: ModelKind,
  models: JobModels,
  made: MadeBefore,
  speaks: boolean,
): number =>
  kindsMade(speaks).includes(kind) ? usdPerSecOf(kind, models, madeTheSameWay(made, speaks)) : 0;

export const readingUsdPerSec = (made: MadeBefore, speaks: boolean): number =>
  readingUsdPerSecOf(madeTheSameWay(made, speaks), speaks);

export const pricingOf = (models: JobModels, made: MadeBefore, speaks = true): Pricing => ({
  models,
  speaks,
  rates: made.rates,
  perSec: {
    image: kindUsdPerSec("image", models, made, speaks),
    speech: kindUsdPerSec("speech", models, made, speaks),
    motion: kindUsdPerSec("motion", models, made, speaks),
    sound: kindUsdPerSec("sound", models, made, speaks),
    reading: readingUsdPerSec(made, speaks),
  },
});

export const usdPerSec = (models: JobModels, made: MadeBefore, speaks = true): number => {
  const { perSec } = pricingOf(models, made, speaks);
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
  places: SeriesPlaces;
  rates: ClipRates;
}

export function orderPrice({
  scripts,
  jobOf,
  usdOfSeconds,
  seriesTargetSec,
  places,
  rates,
}: OrderPriceInput): OrderPrice {
  const unpricedNow = (script: Script) => {
    const job = jobOf(script.id);
    return readyToMake(job, script, places) && unknownPriceSteps(job) > 0;
  };
  const lines = scripts
    .filter((s) => !unpricedNow(s))
    .map((script): OrderLine => {
      const job = jobOf(script.id);
      return readyToMake(job, script, places)
        ? { scriptId: script.id, usd: costToFinishUsd(job, rates) ?? 0, staged: true }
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
