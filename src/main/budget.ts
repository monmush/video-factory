import { usdPerSec } from "../shared/cost/before-staging";
import {
  autoModel,
  type BudgetModelId,
  type BudgetSaved,
  budgetTooSmall,
  lengthForBudget,
  type PerSecByModel,
  perSecByModel,
  priceAtUsd,
  SHORTEST_BUDGET_SEC,
  seriesPickedModels,
  shortestVideoUsd,
} from "../shared/cost/budget";
import { formatCost } from "../shared/credits";
import type { Series } from "../shared/ipc";
import { modelName } from "../shared/models";
import { guideFromText, seriesTargetSec } from "../shared/series-guide";
import { followSeriesModels } from "../shared/video-job";
import { record } from "./activity";
import { changeSeries, getWorkspace } from "./store";
import * as video from "./video/runner";

export const budgetTooSmallText = (table: PerSecByModel) =>
  `Video ngắn nhất ${SHORTEST_BUDGET_SEC} giây cần khoảng ${formatCost(shortestVideoUsd(table))}`;

async function seriesOf(seriesId: string): Promise<Series> {
  const series = (await getWorkspace()).series.find((s) => s.id === seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  return series;
}

export async function budgetPrices(seriesId: string): Promise<PerSecByModel> {
  const series = await seriesOf(seriesId);
  const pickedNow = seriesPickedModels(series);
  const follow = (job: Parameters<typeof followSeriesModels>[0]) =>
    followSeriesModels(job, pickedNow);
  const made = {
    seriesJobs: (await video.jobsInSeries(seriesId)).map(follow),
    allJobs: await video.allJobs(),
  };
  return perSecByModel(series.models, (models) => usdPerSec(models, made));
}

function savedAnswer(series: Series, table: PerSecByModel): BudgetSaved {
  const targetSec = seriesTargetSec(series);
  const budget = series.budget ?? null;
  return {
    budget,
    targetSec,
    modelName: budget
      ? modelName("speech", seriesPickedModels(series)?.speech ?? budget.model)
      : null,
    videoUsd: budget ? priceAtUsd(targetSec, budget.model, table) : null,
  };
}

function recordBudget(series: Series, saved: BudgetSaved) {
  record({
    name: "budget-set",
    seriesId: series.id,
    usd: saved.budget?.usd ?? null,
    targetSec: saved.targetSec,
    ...(saved.modelName ? { model: saved.modelName } : {}),
    ...(saved.videoUsd !== null ? { videoUsd: saved.videoUsd } : {}),
  });
}

export async function setBudget(
  seriesId: string,
  usd: number | null,
  seconds?: number,
): Promise<BudgetSaved> {
  const table = await budgetPrices(seriesId);
  if (usd !== null && !(usd > 0)) throw new Error("Nhập số tiền cho mỗi video");
  if (usd !== null && budgetTooSmall(usd, table)) throw new Error(budgetTooSmallText(table));
  const series = await changeSeries(seriesId, (current) => {
    if (usd === null) return { budget: null };
    const targetSec = seconds ?? lengthForBudget(usd, seriesTargetSec(current), table);
    if (targetSec === null) throw new Error(budgetTooSmallText(table));
    const model: BudgetModelId = autoModel(usd, targetSec, table);
    const guide = current.guide
      ? { targetSec }
      : { targetSec, confirm: true, seen: guideFromText(current.guidance) };
    return { budget: { usd, model }, guide };
  });
  await video.followModels(seriesId);
  const saved = savedAnswer(series, table);
  recordBudget(series, saved);
  return saved;
}

export async function repickBudgetModel(seriesId: string): Promise<void> {
  const before = await seriesOf(seriesId);
  if (!before.budget) return;
  const table = await budgetPrices(seriesId);
  const model = autoModel(before.budget.usd, seriesTargetSec(before), table);
  if (model === before.budget.model) return;
  const series = await changeSeries(seriesId, (current) =>
    current.budget ? { budget: { ...current.budget, model } } : {},
  );
  await video.followModels(seriesId);
  recordBudget(series, savedAnswer(series, table));
}

export async function budgetOf(seriesId: string): Promise<BudgetSaved> {
  return savedAnswer(await seriesOf(seriesId), await budgetPrices(seriesId));
}
