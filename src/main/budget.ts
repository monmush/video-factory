import { randomUUID } from "node:crypto";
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
import { type BatchBudget, batchLines } from "../shared/cost/budget-batch";
import { formatCost } from "../shared/credits";
import type { Series } from "../shared/ipc";
import { modelName, resolvedModels } from "../shared/models";
import { finishedScripts } from "../shared/ready-check";
import { guideFromText, seriesTargetSec } from "../shared/series-guide";
import { seriesPlaceId } from "../shared/series-place";
import { stageable } from "../shared/staging-status";
import { followSeriesModels, type VideoJob } from "../shared/video-job";
import { record } from "./activity";
import * as board from "./board";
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

export async function batchBudget(sessionId: string): Promise<BatchBudget | null> {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  if (!series?.budget) return null;
  const picked = seriesPickedModels(series);
  const follow = (job: VideoJob) => followSeriesModels(job, picked);
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, follow(j)]));
  const made = {
    seriesJobs: (await video.jobsInSeries(series.id)).map(follow),
    allJobs: await video.allJobs(),
  };
  const scripts = finishedScripts((await board.getBoard(sessionId)).scripts).filter(stageable);
  return {
    budgetUsd: series.budget.usd,
    lines: batchLines({
      scripts,
      jobOf: (id) => jobs.get(id),
      usdPerSec: usdPerSec(resolvedModels(picked), made),
      seriesTargetSec: seriesTargetSec(series),
      seriesPlaceId: seriesPlaceId(series, ws.assets),
      budgetUsd: series.budget.usd,
    }),
  };
}

export async function shortenScripts(sessionId: string, scriptIds: readonly string[]) {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const targetSec = seriesTargetSec(series ?? {});
  const scripts = (await board.orderedScripts(sessionId)).filter((s) => scriptIds.includes(s.id));
  if (!scripts.length) return null;
  await board.agentRewrite(
    sessionId,
    scripts,
    `Rút gọn kịch bản cho vừa ${targetSec} giây, giữ ý chính và câu chốt.`,
    targetSec,
    { messageId: randomUUID(), touched: new Set() },
  );
  return null;
}
