import { randomUUID } from "node:crypto";
import { formatSeconds } from "../shared/board";
import { usdPerSec } from "../shared/cost/before-staging";
import {
  autoModel,
  BUDGET_MODEL_ORDER,
  type BudgetModelId,
  type BudgetSaved,
  budgetTooSmall,
  ceilingOfBudget,
  lengthFitsBudget,
  lengthForBudget,
  longestLengthWithin,
  longestSecWithin,
  type PerSecByModel,
  perSecByModel,
  priceAtUsd,
  type SeriesBudget,
  SHORTEST_BUDGET_SEC,
  seriesPickedModels,
  shortestVideoUsd,
} from "../shared/cost/budget";
import {
  type BatchBudget,
  type BatchLine,
  batchLines,
  waitsForBudgetChoice,
} from "../shared/cost/budget-batch";
import { withCeilingFromBudget } from "../shared/cost/budget-start";
import { ceilingWait, committedUsd } from "../shared/cost/ceiling";
import { spentUsd } from "../shared/cost/charges";
import { costToFinishUsd } from "../shared/cost/estimate";
import { formatCost } from "../shared/credits";
import type { FitReport, Script, Series, ShortenReport } from "../shared/ipc";
import { modelName, resolvedModels, type SeriesModels } from "../shared/models";
import { lengthFit, scriptSeconds } from "../shared/pace";
import { finishedScripts } from "../shared/ready-check";
import { GUIDE_LENGTH_CHOICES, guideFromText, seriesTargetSec } from "../shared/series-guide";
import { seriesPlaceId } from "../shared/series-place";
import { stageable } from "../shared/staging-status";
import { followSeriesModels, type VideoJob } from "../shared/video-job";
import { record } from "./activity";
import * as board from "./board";
import { draftSettled } from "./series-guide";
import { changeSeries, getWorkspace } from "./store";
import { textAiIsOwn } from "./text-ai";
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
  return pricesFrom(series.models, (await video.jobsInSeries(seriesId)).map(follow));
}

export const newSeriesBudgetPrices = (models: SeriesModels | undefined) => pricesFrom(models, []);

async function pricesFrom(
  models: SeriesModels | undefined,
  seriesJobs: VideoJob[],
): Promise<PerSecByModel> {
  const made = { seriesJobs, allJobs: await video.allJobs() };
  return perSecByModel(models, (picked) => usdPerSec(picked, made));
}

export interface BudgetAsked {
  usd: number;
  seconds?: number;
}

function assertBudgetFits({ usd, seconds }: BudgetAsked, table: PerSecByModel) {
  if (!(usd > 0)) throw new Error("Nhập số tiền cho mỗi video");
  if (budgetTooSmall(usd, table)) throw new Error(budgetTooSmallText(table));
  if (seconds !== undefined && !lengthFitsBudget(usd, seconds, table)) {
    throw new Error(lengthTooLongText(usd, table));
  }
}

function budgetAt(
  { usd, seconds }: BudgetAsked,
  currentSec: number,
  table: PerSecByModel,
): { budget: SeriesBudget; targetSec: number } {
  const targetSec = seconds ?? lengthForBudget(usd, currentSec, table);
  if (targetSec === null) throw new Error(budgetTooSmallText(table));
  return { budget: { usd, model: autoModel(usd, targetSec, table) }, targetSec };
}

export async function newSeriesBudget(
  asked: BudgetAsked,
  models: SeriesModels | undefined,
  startingSec: number,
): Promise<SeriesBudget> {
  const table = await newSeriesBudgetPrices(models);
  assertBudgetFits(asked, table);
  return budgetAt(asked, startingSec, table).budget;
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

function lengthTooLongText(usd: number, table: PerSecByModel): string {
  const longest = longestLengthWithin(usd, table);
  return longest === null
    ? budgetTooSmallText(table)
    : `Với ${formatCost(usd)} mỗi video, dài nhất ${formatSeconds(longest)}`;
}

export async function setBudget(
  seriesId: string,
  usd: number | null,
  seconds?: number,
): Promise<BudgetSaved> {
  await draftSettled(seriesId);
  const table = await budgetPrices(seriesId);
  const asked = usd === null ? null : { usd, ...(seconds === undefined ? {} : { seconds }) };
  if (asked) assertBudgetFits(asked, table);
  const series = await changeSeries(seriesId, (current) => {
    if (asked === null) return { budget: null };
    const { budget, targetSec } = budgetAt(asked, seriesTargetSec(current), table);
    const guide = current.guide
      ? { targetSec }
      : { targetSec, confirm: true, seen: guideFromText(current.guidance) };
    return { budget, guide };
  });
  await video.followModels(seriesId);
  const saved = savedAnswer(series, table);
  recordBudget(series, saved);
  await video.noteOverBudgetInSeries(seriesId);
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
  await video.noteOverBudgetInSeries(seriesId);
}

export async function budgetOf(seriesId: string): Promise<BudgetSaved> {
  return savedAnswer(await seriesOf(seriesId), await budgetPrices(seriesId));
}

async function priceLines(sessionId: string) {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  const picked = seriesPickedModels(series);
  const follow = (job: VideoJob) => followSeriesModels(job, picked);
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, follow(j)]));
  const made = {
    seriesJobs: (await video.jobsInSeries(series.id)).map(follow),
    allJobs: await video.allJobs(),
  };
  const scripts = finishedScripts((await board.getBoard(sessionId)).scripts).filter(stageable);
  const budgetUsd = series.budget?.usd ?? Number.POSITIVE_INFINITY;
  const lines = batchLines({
    scripts,
    jobOf: (id) => jobs.get(id),
    usdPerSec: usdPerSec(resolvedModels(picked), made),
    seriesTargetSec: seriesTargetSec(series),
    seriesPlaceId: seriesPlaceId(series, ws.assets),
    budgetUsd,
  });
  return { series, jobs, lines };
}

export async function batchBudget(sessionId: string): Promise<BatchBudget | null> {
  const { series, lines } = await priceLines(sessionId);
  return series.budget ? { budgetUsd: series.budget.usd, lines } : null;
}

const lengthPrices = (model: BudgetModelId, table: PerSecByModel) =>
  GUIDE_LENGTH_CHOICES.map(
    (sec) => `${formatSeconds(sec)} ${formatCost(priceAtUsd(sec, model, table))}`,
  ).join(", ");

const longestFor = (usd: number, model: BudgetModelId, table: PerSecByModel) => {
  const sec = longestSecWithin(usd, model, table);
  return sec >= SHORTEST_BUDGET_SEC ? `dài nhất ${formatSeconds(sec)}` : "không đủ";
};

const startedJob = (job: VideoJob | undefined): job is VideoJob =>
  Boolean(job && job.status !== "idle");

function startedTags(job: VideoJob, budgetUsd: number | undefined): string[] {
  const wait = job.status === "done" ? undefined : ceilingWait(job);
  const next =
    job.ceilingUsd === undefined ? withCeilingFromBudget(job, budgetUsd).ceilingUsd : undefined;
  return [
    job.ceilingUsd !== undefined ? `trần ${formatCost(job.ceilingUsd)}` : null,
    wait
      ? `đang chờ ở trần, cần thêm ${formatCost(wait.neededUsd)} để xong (continue_video hoặc stop_video)`
      : null,
    waitsForBudgetChoice(job, budgetUsd)
      ? "bắt đầu trước khi có ngân sách và vượt, chưa tạo tiếp được cho tới khi người dùng giữ nguyên (keep_over_budget)"
      : next !== undefined
        ? `bắt đầu trước khi có ngân sách; tạo tiếp thì có trần ${formatCost(next)}`
        : null,
  ].filter((tag): tag is string => Boolean(tag));
}

function lineText(
  number: number,
  line: BatchLine,
  job: VideoJob | undefined,
  budgetUsd: number | undefined,
): string {
  if (startedJob(job)) {
    const tags = startedTags(job, budgetUsd);
    const { spent, underway, toMake } = madeSoFar(job);
    return `#${number}: đã chi ${formatCost(spent)}, đang gửi ${formatCost(underway)}, còn tạo khoảng ${formatCost(toMake)}${tags.length ? ` (${tags.join("; ")})` : ""}`;
  }
  const price = `${line.exact ? "" : "khoảng "}${formatCost(line.usd)}`;
  const waits = line.exact && line.over && !line.kept;
  const tags = [
    line.exact ? "giá sau dàn dựng" : "ước tính theo độ dài",
    line.over && !line.exact ? "vượt ngân sách" : null,
    waits && line.fitted ? "đã đưa về ngân sách mà vẫn vượt" : null,
    waits
      ? "vượt ngân sách, chưa tạo được cho tới khi đưa về ngân sách (fit_to_budget) hoặc người dùng giữ nguyên (keep_over_budget)"
      : null,
    line.kept ? "giữ nguyên dù vượt" : null,
  ].filter(Boolean);
  return `#${number}: ${price} (${tags.join("; ")})`;
}

function madeSoFar(job: VideoJob) {
  const spent = spentUsd(job);
  return {
    spent,
    underway: committedUsd(job) - spent,
    toMake: job.status === "done" ? 0 : (costToFinishUsd(job) ?? 0),
  };
}

function lineUsd(line: BatchLine, job: VideoJob | undefined): number {
  if (!startedJob(job)) return line.usd;
  const { spent, underway, toMake } = madeSoFar(job);
  return spent + underway + toMake;
}

export async function pricesText(sessionId: string, amountUsd?: number): Promise<string> {
  const { series, jobs, lines } = await priceLines(sessionId);
  const table = await budgetPrices(series.id);
  const targetSec = seriesTargetSec(series);
  const ordered = await board.orderedScripts(sessionId);
  const numberOf = (id: string) => ordered.findIndex((s) => s.id === id) + 1;
  const budget = series.budget;
  const total = lines.reduce((n, l) => n + lineUsd(l, jobs.get(l.scriptId)), 0);
  const head = budget
    ? `Ngân sách mỗi video ${formatCost(budget.usd)}, trần khi tạo ${formatCost(ceilingOfBudget(budget.usd))}. Độ dài series ${targetSec} giây, Tự động đang dùng ${modelName("speech", seriesPickedModels(series)?.speech ?? budget.model)}.`
    : `Series chưa đặt ngân sách. Độ dài series ${targetSec} giây.`;
  const batch = lines.length
    ? `${lines.map((l) => lineText(numberOf(l.scriptId), l, jobs.get(l.scriptId), budget?.usd)).join("\n")}\nTổng ${lines.length} video, gồm đã chi, đang gửi và còn tạo: ${formatCost(total)}${
        budget ? ` trên ${formatCost(lines.length * budget.usd)}` : ""
      }.`
    : "Chưa có kịch bản nào để tính giá.";
  const models = BUDGET_MODEL_ORDER.map(
    (m) =>
      `${modelName("speech", m)}: ${lengthPrices(m, table)}${
        amountUsd ? `; với ${formatCost(amountUsd)} ${longestFor(amountUsd, m, table)}` : ""
      }`,
  ).join("\n");
  return `${head}\n\n${batch}\n\nGiá một video theo mô hình và độ dài (học từ video đã làm):\n${models}`;
}

const shortenInstruction = (targetSec: number) =>
  `Rút gọn kịch bản cho vừa ${targetSec} giây, giữ ý chính và câu chốt.`;

const SHORTEN_NEEDS_OWN_CLAUDE =
  "Rút gọn cần Claude của bạn: chọn Claude ở Cài đặt → AI viết văn bản";

async function shortened(
  sessionId: string,
  scripts: Script[],
  targetSec: number,
  openToEdit: ReadonlySet<string> = new Set(),
): Promise<ShortenReport> {
  if (!scripts.length) return { shortened: [], notShortened: [] };
  if (!textAiIsOwn()) throw new Error(SHORTEN_NEEDS_OWN_CLAUDE);
  const rewrite = await board.agentRewrite(
    sessionId,
    scripts,
    shortenInstruction(targetSec),
    targetSec,
    { messageId: randomUUID(), touched: new Set() },
    openToEdit,
  );
  const changed = new Set(rewrite.changed.map((s) => s.id));
  return {
    shortened: scripts.filter((s) => changed.has(s.id)).map((s) => s.id),
    notShortened: scripts.filter((s) => !changed.has(s.id)).map((s) => s.id),
  };
}

export async function shortenScripts(
  sessionId: string,
  scriptIds: readonly string[],
): Promise<ShortenReport> {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const targetSec = seriesTargetSec(series ?? {});
  const scripts = (await board.orderedScripts(sessionId)).filter((s) => scriptIds.includes(s.id));
  return shortened(sessionId, scripts, targetSec);
}

export async function fitToBudget(
  sessionId: string,
  scriptIds: readonly string[],
): Promise<FitReport> {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  if (!series?.budget) throw new Error("Series chưa có ngân sách");
  const targetSec = seriesTargetSec(series);
  const untouched = await video.untouchedStaged(sessionId, scriptIds);
  const tooLong = (await board.orderedScripts(sessionId)).filter(
    (s) => untouched.includes(s.id) && lengthFit(scriptSeconds(s, targetSec), targetSec) === "long",
  );
  const report = await shortened(sessionId, tooLong, targetSec, new Set(tooLong.map((s) => s.id)));
  const restaged = await video.fitBudget(
    sessionId,
    untouched.filter((id) => !report.notShortened.includes(id)),
    new Set(report.shortened),
  );
  return { restaged, ...report };
}
