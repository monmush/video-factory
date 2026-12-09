import { randomUUID } from "node:crypto";
import { formatSeconds } from "../shared/board";
import { batchItemParts, batchSpending, started } from "../shared/cost/batch-spending";
import { type MadeBefore, pricingOf } from "../shared/cost/before-staging";
import {
  BUDGET_MODEL_ORDER,
  type BudgetChoice,
  type BudgetModelId,
  type BudgetPrices,
  type BudgetSaved,
  budgetPricesOf,
  budgetTooSmall,
  ceilingOfBudget,
  choiceFits,
  choiceOf,
  choiceThatFits,
  isBudgetModelId,
  lengthForBudget,
  longestLengthWithin,
  longestSecWithin,
  modelOfChoice,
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
import { ceilingWait } from "../shared/cost/ceiling";
import { priceBeforeStagingUsd } from "../shared/cost/director-limits";
import { formatCost } from "../shared/credits";
import { editsInPlace } from "../shared/edit-in-place";
import type { FitReport, Script, Series, ShortenReport } from "../shared/ipc";
import { AUTO_LABEL, modelName, resolvedModels, type SeriesModels } from "../shared/models";
import { lengthFit, scriptSeconds } from "../shared/pace";
import { committedIds, finishedScripts } from "../shared/ready-check";
import { GUIDE_LENGTH_CHOICES, guideFromText, seriesTargetSec } from "../shared/series-guide";
import { seriesPlaceId } from "../shared/series-place";
import { stageable } from "../shared/staging-status";
import { followSeriesModels, type VideoJob } from "../shared/video-job";
import { record } from "./activity";
import * as board from "./board";
import { draftSettled } from "./series-guide";
import { changeSeries, getWorkspace, type SeriesChange } from "./store";
import { textAiIsOwn } from "./text-ai";
import * as video from "./video/runner";

export const budgetTooSmallText = (table: BudgetPrices) =>
  `Video ngắn nhất ${SHORTEST_BUDGET_SEC} giây cần khoảng ${formatCost(shortestVideoUsd(table))}`;

async function seriesOf(seriesId: string): Promise<Series> {
  const series = (await getWorkspace()).series.find((s) => s.id === seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  return series;
}

const madeIn = async (series: Series): Promise<MadeBefore> => {
  const pickedNow = seriesPickedModels(series);
  const follow = (job: VideoJob) => followSeriesModels(job, pickedNow);
  return {
    seriesJobs: (await video.jobsInSeries(series.id)).map(follow),
    allJobs: await video.allJobs(),
  };
};

export async function budgetPrices(seriesId: string): Promise<BudgetPrices> {
  const series = await seriesOf(seriesId);
  const made = await madeIn(series);
  return budgetPricesOf(series.models, (picked) => pricingOf(picked, made));
}

export async function newSeriesBudgetPrices(models: SeriesModels | undefined) {
  const made = { seriesJobs: [], allJobs: await video.allJobs() };
  const { speech: _chosenInBudget, ...rest } = models ?? {};
  return budgetPricesOf(rest, (picked) => pricingOf(picked, made));
}

export interface BudgetAsked {
  usd: number;
  seconds?: number;
  model?: BudgetChoice;
}

const choiceName = (choice: BudgetChoice) =>
  choice === null ? AUTO_LABEL : modelName("speech", choice);

function lengthTooLongText(usd: number, table: BudgetPrices, choice: BudgetChoice = null): string {
  const longest = longestLengthWithin(usd, table, choice);
  if (longest === null) {
    return choice === null
      ? budgetTooSmallText(table)
      : `${choiceName(choice)} không vừa ${formatCost(usd)} mỗi video ở độ dài nào`;
  }
  const model = choice === null ? "" : `, ${choiceName(choice)}`;
  return `Với ${formatCost(usd)} mỗi video${model}, dài nhất ${formatSeconds(longest)}`;
}

function assertBudgetFits({ usd, seconds, model }: BudgetAsked, table: BudgetPrices) {
  if (!(usd > 0)) throw new Error("Nhập số tiền cho mỗi video");
  if (budgetTooSmall(usd, table)) throw new Error(budgetTooSmallText(table));
  const choice = model ?? null;
  if (seconds !== undefined && !choiceFits(choice, usd, seconds, table)) {
    throw new Error(lengthTooLongText(usd, table, choice));
  }
}

const choiceBefore = (series: Pick<Series, "budget" | "models">): BudgetChoice => {
  if (series.budget) return choiceOf(series.budget);
  const speech = series.models?.speech;
  return isBudgetModelId(speech) ? speech : null;
};

function budgetAt(
  { usd, seconds, model }: BudgetAsked,
  current: Pick<Series, "budget" | "models">,
  currentSec: number,
  table: BudgetPrices,
): { budget: SeriesBudget; targetSec: number } {
  const targetSec = seconds ?? lengthForBudget(usd, currentSec, table, model ?? null);
  if (targetSec === null) throw new Error(lengthTooLongText(usd, table, model ?? null));
  const choice =
    model === undefined ? choiceThatFits(choiceBefore(current), usd, targetSec, table) : model;
  return {
    budget: { usd, model: modelOfChoice(choice, usd, targetSec, table), auto: choice === null },
    targetSec,
  };
}

export async function newSeriesBudget(
  asked: BudgetAsked,
  models: SeriesModels | undefined,
  startingSec: number,
): Promise<SeriesBudget> {
  const table = await newSeriesBudgetPrices(models);
  assertBudgetFits(asked, table);
  return budgetAt(asked, models ? { models } : {}, startingSec, table).budget;
}

function savedAnswer(series: Series, table: BudgetPrices): BudgetSaved {
  const targetSec = seriesTargetSec(series);
  const budget = series.budget ?? null;
  return {
    budget,
    targetSec,
    modelName: budget
      ? modelName("speech", budget.model)
      : series.models?.speech
        ? modelName("speech", series.models.speech)
        : null,
    videoUsd: budget ? priceAtUsd(targetSec, budget.model, table, budget.usd) : null,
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

const withoutSpeech = (models: SeriesModels | undefined): SeriesModels => {
  const { speech: _inBudget, ...rest } = models ?? {};
  return rest;
};

const keptAfterBudget = (series: Readonly<Series>): SeriesModels | undefined =>
  series.budget
    ? {
        ...series.models,
        speech: series.budget.model,
        motion: series.models?.motion ?? series.budget.model,
      }
    : series.models;

export async function setBudget(
  seriesId: string,
  usd: number | null,
  seconds?: number,
  model?: BudgetChoice,
): Promise<BudgetSaved> {
  await draftSettled(seriesId);
  const table = await budgetPrices(seriesId);
  const asked: BudgetAsked | null =
    usd === null
      ? null
      : {
          usd,
          ...(seconds === undefined ? {} : { seconds }),
          ...(model === undefined ? {} : { model }),
        };
  if (asked) assertBudgetFits(asked, table);
  const series = await changeSeries(seriesId, (current) => {
    if (asked === null) {
      return current.budget ? { budget: null, models: keptAfterBudget(current) ?? {} } : {};
    }
    const { budget, targetSec } = budgetAt(asked, current, seriesTargetSec(current), table);
    const guide = current.guide
      ? { targetSec }
      : { targetSec, confirm: true, seen: guideFromText(current.guidance) };
    return { budget, guide, models: withoutSpeech(current.models) };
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
  const { usd } = before.budget;
  const targetSec = seriesTargetSec(before);
  const choice = choiceThatFits(choiceOf(before.budget), usd, targetSec, table);
  const model = modelOfChoice(choice, usd, targetSec, table);
  if (model === before.budget.model && (choice === null) === before.budget.auto) return;
  const series = await changeSeries(seriesId, (current) =>
    current.budget ? { budget: { ...current.budget, model, auto: choice === null } } : {},
  );
  await video.followModels(seriesId);
  recordBudget(series, savedAnswer(series, table));
  await video.noteOverBudgetInSeries(seriesId);
}

export async function repickAllBudgetModels(): Promise<void> {
  for (const series of (await getWorkspace()).series) {
    if (series.budget) await repickBudgetModel(series.id);
  }
}

export async function budgetChecked(
  current: Readonly<Series>,
  asked: SeriesChange,
): Promise<SeriesChange> {
  const budget = current.budget;
  const speech = asked.models?.speech;
  const targetSec = asked.guide?.targetSec;
  if (!budget || (speech === undefined && targetSec === undefined)) return asked;
  const table = await budgetPrices(current.id);
  const choice: BudgetChoice =
    speech === undefined ? choiceOf(budget) : isBudgetModelId(speech) ? speech : null;
  if (speech !== undefined && choice === null) {
    throw new Error(
      `Khi có ngân sách, video nhân vật nói chọn trong ô Ngân sách: ${BUDGET_MODEL_ORDER.map((m) => modelName("speech", m)).join(", ")}`,
    );
  }
  const sec = targetSec ?? seriesTargetSec(current);
  if (!choiceFits(choice, budget.usd, sec, table)) {
    throw new Error(lengthTooLongText(budget.usd, table, choice));
  }
  if (speech === undefined) return asked;
  return {
    ...asked,
    models: withoutSpeech(asked.models),
    budget: { ...budget, model: modelOfChoice(choice, budget.usd, sec, table), auto: false },
  };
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
  const pricing = pricingOf(resolvedModels(picked), await madeIn(series));
  const allScripts = (await board.getBoard(sessionId)).scripts;
  const scripts = finishedScripts(allScripts).filter(stageable);
  const budgetUsd = series.budget?.usd ?? Number.POSITIVE_INFINITY;
  const lines = batchLines({
    scripts,
    jobOf: (id) => jobs.get(id),
    usdOfSeconds: (sec) => priceBeforeStagingUsd(pricing, sec, series.budget?.usd),
    seriesTargetSec: seriesTargetSec(series),
    seriesPlaceId: seriesPlaceId(series, ws.assets),
    budgetUsd,
  });
  return { series, jobs, lines, sent: new Set(committedIds(session, allScripts)) };
}

export async function batchBudget(sessionId: string): Promise<BatchBudget | null> {
  const { series, lines } = await priceLines(sessionId);
  return series.budget ? { budgetUsd: series.budget.usd, lines } : null;
}

const lengthPrices = (model: BudgetModelId, table: BudgetPrices, budgetUsd?: number) =>
  GUIDE_LENGTH_CHOICES.map(
    (sec) => `${formatSeconds(sec)} ${formatCost(priceAtUsd(sec, model, table, budgetUsd))}`,
  ).join(", ");

const longestFor = (usd: number, model: BudgetModelId, table: BudgetPrices) => {
  const sec = longestSecWithin(usd, model, table);
  return sec >= SHORTEST_BUDGET_SEC ? `dài nhất ${formatSeconds(sec)}` : "không đủ";
};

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
  if (started(job)) {
    const tags = startedTags(job, budgetUsd);
    const { spent, underway, toMake } = batchItemParts({ priceUsd: line.usd, job });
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

function sentBatchText(
  lines: readonly BatchLine[],
  jobs: ReadonlyMap<string, VideoJob>,
  budgetUsd: number | undefined,
): string {
  const made = batchSpending(
    lines.map((l) => ({ priceUsd: l.usd, job: jobs.get(l.scriptId) })),
    budgetUsd,
  );
  const against = budgetUsd === undefined ? "" : ` trên ${formatCost(made.capUsd)}`;
  const before = made.madeBeforeBudget
    ? ` ${made.madeBeforeBudget} video bắt đầu trước khi có ngân sách không tính vào tổng này.`
    : "";
  return `Đã gửi làm video, ${made.counted} video: đã chi ${formatCost(made.spentUsd)}, đang gửi ${formatCost(made.underwayUsd)}, còn tạo khoảng ${formatCost(made.toMakeUsd)}; tổng ${formatCost(made.totalUsd)}${against} (như thanh công cụ ở bước Video).${before}`;
}

function unsentBatchText(lines: readonly BatchLine[], budgetUsd: number | undefined): string {
  const usd = lines.reduce((n, l) => n + l.usd, 0);
  const against = budgetUsd === undefined ? "" : ` trên ${formatCost(lines.length * budgetUsd)}`;
  return `Chưa gửi làm video, ${lines.length} video: khoảng ${formatCost(usd)}${against} (như thanh công cụ ở bước Kịch bản).`;
}

export async function pricesText(sessionId: string, amountUsd?: number): Promise<string> {
  const { series, jobs, lines, sent } = await priceLines(sessionId);
  const ordered = await board.orderedScripts(sessionId);
  const numberOf = (id: string) => ordered.findIndex((s) => s.id === id) + 1;
  const budget = series.budget;
  const sentLines = lines.filter((l) => sent.has(l.scriptId));
  const unsentLines = lines.filter((l) => !sent.has(l.scriptId));
  const batch = lines.length
    ? [
        lines
          .map((l) => lineText(numberOf(l.scriptId), l, jobs.get(l.scriptId), budget?.usd))
          .join("\n"),
        sentLines.length ? sentBatchText(sentLines, jobs, budget?.usd) : "",
        unsentLines.length ? unsentBatchText(unsentLines, budget?.usd) : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "Chưa có kịch bản nào để tính giá.";
  return `${await seriesPricesText(series.id, amountUsd)}\n\n${batch}`;
}

export async function seriesPricesText(seriesId: string, amountUsd?: number): Promise<string> {
  const series = await seriesOf(seriesId);
  const table = await budgetPrices(seriesId);
  const targetSec = seriesTargetSec(series);
  const budget = series.budget;
  const head = budget
    ? `${series.name}: ngân sách mỗi video ${formatCost(budget.usd)}, trần khi tạo ${formatCost(ceilingOfBudget(budget.usd))}. Độ dài series ${targetSec} giây. Video nhân vật nói: ${modelName("speech", budget.model)}, ${budget.auto ? "Tự động chọn (theo ngân sách và độ dài)" : "người dùng chọn trong ô Ngân sách"}.`
    : `${series.name}: chưa đặt ngân sách. Độ dài series ${targetSec} giây.`;
  const models = BUDGET_MODEL_ORDER.map(
    (m) =>
      `${modelName("speech", m)}: ${lengthPrices(m, table, budget?.usd)}${
        amountUsd ? `; với ${formatCost(amountUsd)} ${longestFor(amountUsd, m, table)}` : ""
      }`,
  ).join("\n");
  return `${head}\n\nGiá một video theo mô hình và độ dài (học từ video đã làm):\n${models}`;
}

const shortenInstruction = (targetSec: number) =>
  `Rút gọn kịch bản cho vừa ${targetSec} giây, giữ ý chính và câu chốt.`;

const SHORTEN_NEEDS_OWN_CLAUDE =
  "Rút gọn cần Claude của bạn: chọn Claude ở Cài đặt → AI viết văn bản";

async function openInPlace(sessionId: string, scripts: readonly Script[]): Promise<Set<string>> {
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, j]));
  return new Set(scripts.filter((s) => editsInPlace(true, jobs.get(s.id))).map((s) => s.id));
}

async function shortened(
  sessionId: string,
  scripts: Script[],
  targetSec: number,
  log: board.TurnLog = { messageId: randomUUID(), touched: new Set() },
): Promise<ShortenReport> {
  if (!scripts.length) return { shortened: [], notShortened: [], newVersions: [] };
  if (!textAiIsOwn()) throw new Error(SHORTEN_NEEDS_OWN_CLAUDE);
  const rewrite = await board.agentRewrite(
    sessionId,
    scripts,
    shortenInstruction(targetSec),
    targetSec,
    log,
    { openToEdit: await openInPlace(sessionId, scripts), shortening: true },
  );
  const versionOf = new Map(rewrite.versions.map((v) => [v.versionId, v.sourceId]));
  const changed = new Set(rewrite.changed.map((s) => versionOf.get(s.id) ?? s.id));
  return {
    shortened: scripts.filter((s) => changed.has(s.id)).map((s) => s.id),
    notShortened: scripts.filter((s) => !changed.has(s.id)).map((s) => s.id),
    newVersions: rewrite.versions,
  };
}

export async function shortenScripts(
  sessionId: string,
  scriptIds: readonly string[],
  log?: board.TurnLog,
): Promise<ShortenReport> {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const targetSec = seriesTargetSec(series ?? {});
  const scripts = (await board.orderedScripts(sessionId)).filter((s) => scriptIds.includes(s.id));
  return shortened(sessionId, scripts, targetSec, log);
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
  const report = await shortened(sessionId, tooLong, targetSec);
  const restaged = await video.fitBudget(
    sessionId,
    untouched.filter((id) => !report.notShortened.includes(id)),
    new Set(report.shortened),
  );
  return { restaged, ...report };
}
