import { MAX_TARGET_SEC } from "../board";
import { type JobModels, resolvedModels, type SeriesModels } from "../models";
import { GUIDE_LENGTH_CHOICES } from "../series-guide";
import type { VideoModelId } from "../video-models";
import { type Pricing, ROOM_ABOVE_ESTIMATE } from "./before-staging";
import { priceBeforeStagingUsd } from "./director-limits";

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
  auto: boolean;
}

export type BudgetChoice = BudgetModelId | null;

export const choiceOf = (budget: Pick<SeriesBudget, "model" | "auto">): BudgetChoice =>
  budget.auto ? null : budget.model;

export interface BudgetSaved {
  budget: SeriesBudget | null;
  targetSec: number;
  modelName: string | null;
  videoUsd: number | null;
  droppedPick?: BudgetModelId;
}

export type BudgetPrices = Readonly<Record<BudgetModelId, Pricing>>;

const CENT_ROUNDING_USD = 0.005;

export const isBudgetModelId = (id: unknown): id is BudgetModelId =>
  (BUDGET_MODEL_ORDER as readonly unknown[]).includes(id);

export function seriesBudget(raw: unknown): SeriesBudget | undefined {
  const given = raw as Partial<SeriesBudget> | null | undefined;
  const usd = Number(given?.usd);
  if (!(usd > 0) || !isBudgetModelId(given?.model)) return undefined;
  return { usd, model: given.model, auto: given.auto !== false };
}

export const modelsUnderBudget = (
  chosen: SeriesModels | undefined,
  model: BudgetModelId,
): JobModels => resolvedModels({ ...chosen, speech: model, motion: chosen?.motion ?? model });

export const seriesPickedModels = (series: {
  models?: SeriesModels;
  budget?: Pick<SeriesBudget, "model">;
}): SeriesModels | undefined =>
  series.budget
    ? {
        ...series.models,
        speech: series.budget.model,
        motion: series.models?.motion ?? series.budget.model,
      }
    : series.models;

export function budgetPricesOf(
  chosen: SeriesModels | undefined,
  pricing: (models: JobModels) => Pricing,
): BudgetPrices {
  const table = {} as Record<BudgetModelId, Pricing>;
  for (const id of BUDGET_MODEL_ORDER) table[id] = pricing(modelsUnderBudget(chosen, id));
  return table;
}

export const priceAtUsd = (
  seconds: number,
  model: BudgetModelId,
  table: BudgetPrices,
  budgetUsd?: number,
) => priceBeforeStagingUsd(table[model], seconds, budgetUsd);

export const fitsBudget = (priceUsd: number, budgetUsd: number) =>
  priceUsd <= budgetUsd + CENT_ROUNDING_USD;

export const modelFits = (
  usd: number,
  seconds: number,
  model: BudgetModelId,
  table: BudgetPrices,
) => fitsBudget(priceAtUsd(seconds, model, table, usd), usd);

export function longestSecWithin(usd: number, model: BudgetModelId, table: BudgetPrices): number {
  for (let sec = MAX_TARGET_SEC; sec > 0; sec--) {
    if (modelFits(usd, sec, model, table)) return sec;
  }
  return 0;
}

const cheapest = (seconds: number, table: BudgetPrices, usd?: number): BudgetModelId =>
  BUDGET_MODEL_ORDER.reduce((best, id) =>
    priceAtUsd(seconds, id, table, usd) < priceAtUsd(seconds, best, table, usd) ? id : best,
  );

export function autoModel(usd: number, seconds: number, table: BudgetPrices): BudgetModelId {
  return (
    BUDGET_MODEL_ORDER.find((id) => modelFits(usd, seconds, id, table)) ??
    cheapest(seconds, table, usd)
  );
}

export const modelOfChoice = (
  choice: BudgetChoice,
  usd: number,
  seconds: number,
  table: BudgetPrices,
): BudgetModelId => choice ?? autoModel(usd, seconds, table);

export const choiceFits = (
  choice: BudgetChoice,
  usd: number,
  seconds: number,
  table: BudgetPrices,
) =>
  choice === null
    ? BUDGET_MODEL_ORDER.some((id) => modelFits(usd, seconds, id, table))
    : modelFits(usd, seconds, choice, table);

export const choiceThatFits = (
  choice: BudgetChoice,
  usd: number,
  seconds: number,
  table: BudgetPrices,
): BudgetChoice => (choice !== null && modelFits(usd, seconds, choice, table) ? choice : null);

export interface ChoiceAfterBudget {
  choice: BudgetChoice;
  droppedPick: BudgetModelId | null;
}

export function choiceAfterBudget(
  asked: BudgetChoice | undefined,
  before: Pick<SeriesBudget, "model" | "auto"> | undefined,
  usd: number,
  seconds: number,
  table: BudgetPrices,
): ChoiceAfterBudget {
  if (asked !== undefined) return { choice: asked, droppedPick: null };
  const kept = before ? choiceOf(before) : null;
  const choice = choiceThatFits(kept, usd, seconds, table);
  return { choice, droppedPick: kept !== null && choice === null ? kept : null };
}

export const lengthFitsBudget = (usd: number, seconds: number, table: BudgetPrices) =>
  choiceFits(null, usd, seconds, table);

const NOTHING_LEFT_FOR_PICTURES_USD = 0;

export const shortestVideoUsd = (table: BudgetPrices) =>
  priceAtUsd(
    SHORTEST_BUDGET_SEC,
    cheapest(SHORTEST_BUDGET_SEC, table, NOTHING_LEFT_FOR_PICTURES_USD),
    table,
    NOTHING_LEFT_FOR_PICTURES_USD,
  );

export const budgetTooSmall = (usd: number, table: BudgetPrices) =>
  !lengthFitsBudget(usd, SHORTEST_BUDGET_SEC, table);

export function longestLengthWithin(
  usd: number,
  table: BudgetPrices,
  choice: BudgetChoice = null,
): number | null {
  const fitting = GUIDE_LENGTH_CHOICES.filter((sec) => choiceFits(choice, usd, sec, table));
  return fitting.at(-1) ?? null;
}

export const lengthForBudget = (
  usd: number,
  current: number,
  table: BudgetPrices,
  choice: BudgetChoice = null,
) => (choiceFits(choice, usd, current, table) ? current : longestLengthWithin(usd, table, choice));

export interface BudgetRow {
  model: BudgetModelId;
  longestSec: number;
  priceUsd: number;
  fits: boolean;
}

export function budgetRows(usd: number, seconds: number, table: BudgetPrices): BudgetRow[] {
  return BUDGET_MODEL_ORDER.map((model) => {
    const priceUsd = priceAtUsd(seconds, model, table, usd);
    return {
      model,
      longestSec: longestSecWithin(usd, model, table),
      priceUsd,
      fits: fitsBudget(priceUsd, usd),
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
