import { MAX_TARGET_SEC } from "../board";
import {
  AUTO_MODELS,
  type JobModels,
  MODEL_KINDS,
  type ModelKind,
  resolvedModels,
  type SeriesModels,
  seriesModels,
  withModel,
} from "../models";
import { GUIDE_LENGTH_CHOICES } from "../series-guide";
import type { VideoModelId } from "../video-models";
import { kindsMade, type Pricing, ROOM_ABOVE_ESTIMATE } from "./before-staging";
import type { ClipRates } from "./clip-rates";
import { priceBeforeStagingUsd } from "./director-limits";

const TALKING_STEPS_UNDER_BUDGET = [
  "happy-wan",
  "veo-3-1-lite",
  "heygen-video",
] as const satisfies readonly VideoModelId[];

const MOVING_STEPS_UNDER_BUDGET = [
  "happy-wan",
  "heygen-video",
  "veo-3-1-lite",
] as const satisfies readonly VideoModelId[];

const AUTO_STEPS_UNDER_BUDGET: Readonly<Record<ModelKind, readonly string[]>> = {
  image: [AUTO_MODELS.image],
  speech: TALKING_STEPS_UNDER_BUDGET,
  motion: MOVING_STEPS_UNDER_BUDGET,
  sound: [AUTO_MODELS.sound],
};

export const SHORTEST_BUDGET_SEC = GUIDE_LENGTH_CHOICES[0];

export interface SeriesBudget {
  usd: number;
  autoModels: SeriesModels;
}

export interface BudgetSaved {
  budget: SeriesBudget | null;
  targetSec: number;
  models: JobModels;
  picked: SeriesModels;
  videoUsd: number;
}

export interface BudgetPrices {
  speaks: boolean;
  perSec: Readonly<Record<ModelKind, Readonly<Record<string, number>>>>;
  readingPerSec: number;
  rates: ClipRates;
}

const CENT_ROUNDING_USD = 0.005;

interface BudgetBeforeModelsMoved {
  usd: number;
  model: string;
  auto: boolean;
}

function beforeModelsMoved(raw: unknown): BudgetBeforeModelsMoved | null {
  const given = raw as Partial<BudgetBeforeModelsMoved> | null | undefined;
  const usd = Number(given?.usd);
  return usd > 0 && typeof given?.model === "string"
    ? { usd, model: given.model, auto: given.auto !== false }
    : null;
}

export function seriesBudget(raw: unknown): SeriesBudget | undefined {
  const old = beforeModelsMoved(raw);
  if (old) {
    return {
      usd: old.usd,
      autoModels: seriesModels({ speech: old.model, motion: old.model }) ?? {},
    };
  }
  const given = raw as Partial<SeriesBudget> | null | undefined;
  const usd = Number(given?.usd);
  if (!(usd > 0)) return undefined;
  return { usd, autoModels: seriesModels(given?.autoModels) ?? {} };
}

export function pickedWhenBudgetHeldIt(raw: unknown): SeriesModels {
  const old = beforeModelsMoved(raw);
  return old && !old.auto ? (seriesModels({ speech: old.model }) ?? {}) : {};
}

export const seriesPickedModels = (series: {
  models?: SeriesModels;
  budget?: Pick<SeriesBudget, "autoModels">;
}): SeriesModels | undefined =>
  series.budget ? { ...series.budget.autoModels, ...series.models } : series.models;

export const kindsOf = (table: Pick<BudgetPrices, "speaks">): readonly ModelKind[] =>
  kindsMade(table.speaks);

export function budgetPricesOf(
  speaks: boolean,
  usdPerSecOf: (kind: ModelKind, models: JobModels) => number,
  readingPerSec: number,
  rates: ClipRates,
): BudgetPrices {
  const used = kindsMade(speaks);
  const perSec = {} as Record<ModelKind, Record<string, number>>;
  for (const { kind, models } of MODEL_KINDS) {
    perSec[kind] = {};
    if (!used.includes(kind)) continue;
    for (const { id } of models) {
      perSec[kind][id] = usdPerSecOf(kind, resolvedModels({ [kind]: id }));
    }
  }
  return { speaks, perSec, readingPerSec, rates };
}

export const pricingFor = (table: BudgetPrices, models: JobModels): Pricing => ({
  models,
  speaks: table.speaks,
  rates: table.rates,
  perSec: {
    image: table.perSec.image[models.image] ?? 0,
    speech: table.perSec.speech[models.speech] ?? 0,
    motion: table.perSec.motion[models.motion] ?? 0,
    sound: table.perSec.sound[models.sound] ?? 0,
    reading: table.readingPerSec,
  },
});

export const videoUsd = (
  table: BudgetPrices,
  models: JobModels,
  seconds: number,
  budgetUsd?: number,
): number => priceBeforeStagingUsd(pricingFor(table, models), seconds, budgetUsd);

export const fitsBudget = (priceUsd: number, budgetUsd: number) =>
  priceUsd <= budgetUsd + CENT_ROUNDING_USD;

const pickedIn = (table: BudgetPrices, picked: SeriesModels | undefined): SeriesModels => {
  const used: SeriesModels = {};
  for (const kind of kindsOf(table)) {
    const id = picked?.[kind];
    if (id) Object.assign(used, { [kind]: id });
  }
  return used;
};

const autoKinds = (table: BudgetPrices, picked: SeriesModels | undefined): ModelKind[] =>
  kindsOf(table).filter((kind) => !picked?.[kind]);

const topCostOf = (table: BudgetPrices, kind: ModelKind) =>
  table.perSec[kind][AUTO_STEPS_UNDER_BUDGET[kind][0] as string] ?? 0;

const costliestLast = (table: BudgetPrices, kinds: readonly ModelKind[]): ModelKind[] =>
  [...kinds].sort((a, b) => topCostOf(table, a) - topCostOf(table, b));

function inPreferenceOrder(kinds: readonly ModelKind[]): SeriesModels[] {
  const [first, ...rest] = kinds;
  if (!first) return [{}];
  const after = inPreferenceOrder(rest);
  return AUTO_STEPS_UNDER_BUDGET[first].flatMap((id) =>
    after.map((combo) => ({ [first]: id, ...combo })),
  );
}

export function autoUnderBudget(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
): SeriesModels {
  const kept = pickedIn(table, picked);
  const priceOf = (combo: SeriesModels) =>
    videoUsd(table, resolvedModels({ ...combo, ...kept }), seconds, usd);
  const combos = inPreferenceOrder(costliestLast(table, autoKinds(table, picked)));
  const fitting = combos.find((combo) => fitsBudget(priceOf(combo), usd));
  if (fitting) return fitting;
  return combos.reduce((best, combo) => (priceOf(combo) < priceOf(best) ? combo : best));
}

export const modelsInEffect = (
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number | undefined,
  seconds: number,
): JobModels =>
  resolvedModels({
    ...(usd === undefined ? {} : autoUnderBudget(table, picked, usd, seconds)),
    ...pickedIn(table, picked),
  });

export const priceInEffect = (
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number | undefined,
  seconds: number,
): number => videoUsd(table, modelsInEffect(table, picked, usd, seconds), seconds, usd);

export const picksFit = (
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
) => fitsBudget(priceInEffect(table, picked, usd, seconds), usd);

export const lengthFitsBudget = (usd: number, seconds: number, table: BudgetPrices) =>
  picksFit(table, {}, usd, seconds);

export function longestLengthWithin(
  usd: number,
  table: BudgetPrices,
  picked: SeriesModels | undefined = {},
): number | null {
  const fitting = GUIDE_LENGTH_CHOICES.filter((sec) => picksFit(table, picked, usd, sec));
  return fitting.at(-1) ?? null;
}

export function longestSecWithin(
  usd: number,
  table: BudgetPrices,
  picked: SeriesModels | undefined = {},
): number {
  for (let sec = MAX_TARGET_SEC; sec > 0; sec--) {
    if (picksFit(table, picked, usd, sec)) return sec;
  }
  return 0;
}

export function kindsOverBudget(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
): ModelKind[] {
  let left = pickedIn(table, picked);
  const dropped: ModelKind[] = [];
  while (!picksFit(table, left, usd, seconds)) {
    const kinds = Object.keys(left) as ModelKind[];
    const priceWithout = (kind: ModelKind) =>
      priceInEffect(table, withModel(left, kind, null), usd, seconds);
    const next = kinds.reduce<ModelKind | null>(
      (best, kind) => (best === null || priceWithout(kind) < priceWithout(best) ? kind : best),
      null,
    );
    if (next === null) break;
    dropped.push(next);
    left = withModel(left, next, null);
  }
  return dropped;
}

export const withoutKinds = (
  picked: SeriesModels | undefined,
  kinds: readonly ModelKind[],
): SeriesModels =>
  kinds.reduce<SeriesModels>((next, kind) => withModel(next, kind, null), picked ?? {});

export interface LengthRow {
  seconds: number;
  priceUsd: number;
  fits: boolean;
}

export const lengthRows = (
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  lengths: readonly number[],
): LengthRow[] =>
  lengths.map((seconds) => {
    const priceUsd = priceInEffect(table, picked, usd, seconds);
    return { seconds, priceUsd, fits: fitsBudget(priceUsd, usd) };
  });

export type BudgetFix = { auto: ModelKind[] } | { shortenTo: number };

export function budgetFix(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
): BudgetFix | null {
  if (picksFit(table, picked, usd, seconds)) return null;
  const kinds = kindsOverBudget(table, picked, usd, seconds);
  if (kinds.length > 0 && picksFit(table, withoutKinds(picked, kinds), usd, seconds)) {
    return { auto: kinds };
  }
  const shorter = longestLengthWithin(usd, table, picked);
  return shorter !== null && shorter < seconds ? { shortenTo: shorter } : null;
}

export interface KindRow {
  id: string;
  priceUsd: number;
  fits: boolean;
}

export function kindRows(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  kind: ModelKind,
  usd: number,
  seconds: number,
): { auto: KindRow; models: KindRow[] } {
  const row = (id: string | null): KindRow => {
    const next = withModel(picked, kind, id);
    const priceUsd = priceInEffect(table, next, usd, seconds);
    return {
      id: id ?? modelsInEffect(table, next, usd, seconds)[kind],
      priceUsd,
      fits: fitsBudget(priceUsd, usd),
    };
  };
  const offered = kindsOf(table).includes(kind)
    ? (MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [])
    : [];
  return { auto: row(null), models: offered.map((m) => row(m.id)) };
}

export const ceilingOfBudget = (budgetUsd: number) => budgetUsd * (1 + ROOM_ABOVE_ESTIMATE);

export const startingCeilingUsd = (budgetUsd: number, exactUsd: number, keptOver: boolean) =>
  ceilingOfBudget(keptOver ? Math.max(budgetUsd, exactUsd) : budgetUsd);

export const overBudget = (priceUsd: number, budgetUsd: number) => !fitsBudget(priceUsd, budgetUsd);

const FLOATING_POINT_ERROR_USD = 1e-9;

export const mayPayUnderCeiling = (committedUsd: number, stepUsd: number, ceilingUsd: number) =>
  committedUsd + stepUsd <= ceilingUsd + FLOATING_POINT_ERROR_USD;
