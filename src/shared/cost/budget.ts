import { MAX_TARGET_SEC } from "../board";
import { type JobModels, resolvedModels, type SeriesModels } from "../models";
import { GUIDE_LENGTH_CHOICES } from "../series-guide";
import type { VideoModelId } from "../video-models";
import { ROOM_ABOVE_ESTIMATE } from "./before-staging";

export const BUDGET_MODEL_ORDER = [
  "happy-wan",
  "minimax-h3-max-turbo",
  "veo-3-1-lite",
  "gemini-omni-flash",
] as const satisfies readonly VideoModelId[];

export type BudgetModelId = (typeof BUDGET_MODEL_ORDER)[number];

export const SHORTEST_BUDGET_SEC = GUIDE_LENGTH_CHOICES[0];

export interface SeriesBudget {
  usd: number;
  model: BudgetModelId;
}

export interface BudgetSaved {
  budget: SeriesBudget | null;
  targetSec: number;
  modelName: string | null;
  videoUsd: number | null;
}

export type PerSecByModel = Readonly<Record<BudgetModelId, number>>;

const CENT_ROUNDING_USD = 0.005;

export const isBudgetModelId = (id: unknown): id is BudgetModelId =>
  (BUDGET_MODEL_ORDER as readonly unknown[]).includes(id);

export function seriesBudget(raw: unknown): SeriesBudget | undefined {
  const given = raw as Partial<SeriesBudget> | null | undefined;
  const usd = Number(given?.usd);
  if (!(usd > 0) || !isBudgetModelId(given?.model)) return undefined;
  return { usd, model: given.model };
}

export const videoPickedByHand = (chosen: SeriesModels | undefined) =>
  Boolean(chosen?.speech && chosen.motion);

export const modelsUnderBudget = (
  chosen: SeriesModels | undefined,
  model: BudgetModelId,
): JobModels => resolvedModels({ speech: model, motion: model, ...chosen });

export const seriesPickedModels = (series: {
  models?: SeriesModels;
  budget?: SeriesBudget;
}): SeriesModels | undefined =>
  series.budget
    ? { speech: series.budget.model, motion: series.budget.model, ...series.models }
    : series.models;

export function perSecByModel(
  chosen: SeriesModels | undefined,
  usdPerSec: (models: JobModels) => number,
): PerSecByModel {
  const table = {} as Record<BudgetModelId, number>;
  for (const id of BUDGET_MODEL_ORDER) table[id] = usdPerSec(modelsUnderBudget(chosen, id));
  return table;
}

export const priceAtUsd = (seconds: number, model: BudgetModelId, table: PerSecByModel) =>
  seconds * table[model];

export const longestSecWithin = (usd: number, model: BudgetModelId, table: PerSecByModel) =>
  Math.min(MAX_TARGET_SEC, Math.floor(usd / table[model] + 1e-9));

export const fitsBudget = (priceUsd: number, budgetUsd: number) =>
  priceUsd <= budgetUsd + CENT_ROUNDING_USD;

const cheapest = (table: PerSecByModel): BudgetModelId =>
  BUDGET_MODEL_ORDER.reduce((best, id) => (table[id] < table[best] ? id : best));

export function autoModel(usd: number, seconds: number, table: PerSecByModel): BudgetModelId {
  return (
    BUDGET_MODEL_ORDER.find((id) => fitsBudget(priceAtUsd(seconds, id, table), usd)) ??
    cheapest(table)
  );
}

export const lengthFitsBudget = (usd: number, seconds: number, table: PerSecByModel) =>
  BUDGET_MODEL_ORDER.some((id) => fitsBudget(priceAtUsd(seconds, id, table), usd));

export const shortestVideoUsd = (table: PerSecByModel) =>
  priceAtUsd(SHORTEST_BUDGET_SEC, cheapest(table), table);

export const budgetTooSmall = (usd: number, table: PerSecByModel) =>
  !lengthFitsBudget(usd, SHORTEST_BUDGET_SEC, table);

export function longestLengthWithin(usd: number, table: PerSecByModel): number | null {
  const fitting = GUIDE_LENGTH_CHOICES.filter((sec) => lengthFitsBudget(usd, sec, table));
  return fitting.at(-1) ?? null;
}

export const lengthForBudget = (usd: number, current: number, table: PerSecByModel) =>
  lengthFitsBudget(usd, current, table) ? current : longestLengthWithin(usd, table);

export interface BudgetRow {
  model: BudgetModelId;
  longestSec: number;
  priceUsd: number;
  fits: boolean;
  auto: boolean;
}

export function budgetRows(
  usd: number,
  seconds: number,
  table: PerSecByModel,
  byHand: boolean,
): BudgetRow[] {
  const picked = byHand ? null : autoModel(usd, seconds, table);
  return BUDGET_MODEL_ORDER.map((model) => {
    const priceUsd = priceAtUsd(seconds, model, table);
    return {
      model,
      longestSec: longestSecWithin(usd, model, table),
      priceUsd,
      fits: fitsBudget(priceUsd, usd),
      auto: model === picked,
    };
  });
}

export const ceilingOfBudget = (budgetUsd: number) => budgetUsd * (1 + ROOM_ABOVE_ESTIMATE);

export const startingCeilingUsd = (budgetUsd: number, exactUsd: number, keptOver: boolean) =>
  ceilingOfBudget(keptOver ? Math.max(budgetUsd, exactUsd) : budgetUsd);

export const overBudget = (priceUsd: number, budgetUsd: number) => !fitsBudget(priceUsd, budgetUsd);

const FLOATING_POINT_ERROR_USD = 1e-9;

export const mayPayUnderCeiling = (committedUsd: number, stepUsd: number, ceilingUsd: number) =>
  committedUsd + stepUsd <= ceilingUsd + FLOATING_POINT_ERROR_USD;
