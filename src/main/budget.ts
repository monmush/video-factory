import { randomUUID } from "node:crypto";
import { formatSeconds, numberIn } from "../shared/board";
import { batchItemParts, batchSpending, started } from "../shared/cost/batch-spending";
import {
  kindUsdPerSec,
  type MadeBefore,
  madeBefore,
  pricingOf,
  readingUsdPerSec,
} from "../shared/cost/before-staging";
import {
  autoUnderBudget,
  type BudgetPrices,
  type BudgetSaved,
  budgetFix,
  budgetPricesOf,
  ceilingOfBudget,
  fitsBudget,
  kindRows,
  kindsOf,
  lengthFitsBudget,
  longestLengthWithin,
  longestSecWithin,
  modelsInEffect,
  picksFit,
  priceInEffect,
  type SeriesBudget,
  SHORTEST_BUDGET_SEC,
  seriesPickedModels,
} from "../shared/cost/budget";
import {
  type BatchBudget,
  type BatchLine,
  batchLines,
  waitsForBudgetChoice,
} from "../shared/cost/budget-batch";
import { withCeilingFromBudget } from "../shared/cost/budget-start";
import { ceilingWait } from "../shared/cost/ceiling";
import type { ClipRates } from "../shared/cost/clip-rates";
import { priceBeforeStagingUsd } from "../shared/cost/director-limits";
import { formatCost } from "../shared/credits";
import { editsInPlace } from "../shared/edit-in-place";
import { type FormatKind, isSpeakerUnseen } from "../shared/formats";
import type { FitReport, Script, Series, ShortenReport } from "../shared/ipc";
import { groupNote } from "../shared/model-groups";
import {
  AUTO_LABEL,
  KIND_LABEL,
  type ModelKind,
  modelChoice,
  modelName,
  resolvedModels,
  type SeriesModels,
  unitPriceFact,
  unitPriceLabel,
} from "../shared/models";
import { lengthFit, scriptSeconds } from "../shared/pace";
import { committedIds, finishedScripts } from "../shared/ready-check";
import { GUIDE_LENGTH_CHOICES, guideFromText, seriesTargetSec } from "../shared/series-guide";
import { seriesPlaces } from "../shared/series-place";
import { stageable } from "../shared/staging-status";
import { followSeriesModels, type VideoJob } from "../shared/video-job";
import { record } from "./activity";
import * as board from "./board";
import { draftSettled } from "./series-guide";
import { changeSeries, getWorkspace, type SeriesChange } from "./store";
import { textAiIsOwn } from "./text-ai";
import * as video from "./video/runner";

async function seriesOf(seriesId: string): Promise<Series> {
  const series = (await getWorkspace()).series.find((s) => s.id === seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  return series;
}

const speaksIn = (format: FormatKind | null | undefined) => !isSpeakerUnseen(format);

const madeIn = async (series: Series): Promise<MadeBefore> => {
  const pickedNow = seriesPickedModels(series);
  const follow = (job: VideoJob) => followSeriesModels(job, pickedNow);
  return madeBefore((await video.jobsInSeries(series.id)).map(follow), await video.allJobs());
};

const pricesFrom = (made: MadeBefore, speaks: boolean): BudgetPrices =>
  budgetPricesOf(
    speaks,
    (kind, models) => kindUsdPerSec(kind, models, made, speaks),
    readingUsdPerSec(made, speaks),
    made.rates,
  );

export async function budgetPrices(seriesId: string): Promise<BudgetPrices> {
  const series = await seriesOf(seriesId);
  return pricesFrom(await madeIn(series), speaksIn(series.format));
}

export async function newSeriesBudgetPrices(format: FormatKind | null | undefined) {
  return pricesFrom(madeBefore([], await video.allJobs()), speaksIn(format));
}

export interface BudgetAsked {
  usd: number;
  seconds?: number;
}

const pickedNames = (table: BudgetPrices, picked: SeriesModels | undefined) =>
  kindsOf(table)
    .flatMap((kind) => {
      const id = picked?.[kind];
      return id ? [modelName(kind, id)] : [];
    })
    .join(", ");

function lengthOverText(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
): string {
  const price = formatCost(priceInEffect(table, picked, usd, seconds));
  const head = `Video ${formatSeconds(seconds)} khoảng ${price}, trên ngân sách ${formatCost(usd)}`;
  if (lengthFitsBudget(usd, seconds, table)) {
    return `${head} vì mô hình đã chọn (${pickedNames(table, picked)}). Dùng Tự động hoặc chọn mô hình khác ở Mô hình`;
  }
  const longest = longestLengthWithin(usd, table, picked);
  return longest === null
    ? `${head}. Không độ dài nào vừa ngân sách này`
    : `${head}. Dài nhất vừa ngân sách: ${formatSeconds(longest)}`;
}

function assertLengthFits(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number,
  seconds: number,
) {
  if (!picksFit(table, picked, usd, seconds)) {
    throw new Error(lengthOverText(table, picked, usd, seconds));
  }
}

function assertAmount(usd: number) {
  if (!(usd > 0)) throw new Error("Nhập số tiền cho mỗi video");
}

export const lengthEdit = (series: Series, targetSec: number) =>
  series.guide ? { targetSec } : { targetSec, confirm: true, seen: guideFromText(series.guidance) };

export async function newSeriesBudget(
  { usd, seconds }: BudgetAsked,
  models: SeriesModels | undefined,
  format: FormatKind | null | undefined,
  startingSec: number,
): Promise<SeriesBudget> {
  assertAmount(usd);
  const table = await newSeriesBudgetPrices(format);
  if (seconds !== undefined) assertLengthFits(table, models, usd, seconds);
  return { usd, autoModels: autoUnderBudget(table, models, usd, seconds ?? startingSec) };
}

function savedAnswer(series: Series, table: BudgetPrices): BudgetSaved {
  const targetSec = seriesTargetSec(series);
  const budget = series.budget ?? null;
  return {
    budget,
    targetSec,
    models: modelsInEffect(table, series.models, budget?.usd, targetSec),
    picked: series.models ?? {},
    videoUsd: priceInEffect(table, series.models, budget?.usd, targetSec),
  };
}

export const modelsInEffectText = (table: BudgetPrices, saved: BudgetSaved) =>
  kindsOf(table)
    .map((kind) => {
      const name = modelName(kind, saved.models[kind]);
      return `${KIND_LABEL[kind]} ${saved.picked[kind] ? name : `${AUTO_LABEL} (${name})`}`;
    })
    .join(", ");

function recordBudget(series: Series, saved: BudgetSaved) {
  record({
    name: "budget-set",
    seriesId: series.id,
    usd: saved.budget?.usd ?? null,
    targetSec: saved.targetSec,
    models: saved.models,
    videoUsd: saved.videoUsd,
  });
}

export async function setBudget(
  seriesId: string,
  usd: number | null,
  seconds?: number,
): Promise<BudgetSaved> {
  if (usd !== null) assertAmount(usd);
  await draftSettled(seriesId);
  const table = await budgetPrices(seriesId);
  const series = await changeSeries(seriesId, (current) => {
    const length = seconds === undefined ? {} : { guide: lengthEdit(current, seconds) };
    if (usd === null) return current.budget ? { budget: null, ...length } : length;
    if (seconds !== undefined) assertLengthFits(table, current.models, usd, seconds);
    const targetSec = seconds ?? seriesTargetSec(current);
    return {
      budget: { usd, autoModels: autoUnderBudget(table, current.models, usd, targetSec) },
      ...length,
    };
  });
  await video.followModels(seriesId);
  const saved = savedAnswer(series, table);
  recordBudget(series, saved);
  await video.noteOverBudgetInSeries(seriesId);
  return saved;
}

const sameAuto = (a: SeriesModels, b: SeriesModels) =>
  JSON.stringify(resolvedModels(a)) === JSON.stringify(resolvedModels(b));

export async function repickAutoModels(seriesId: string): Promise<void> {
  const before = await seriesOf(seriesId);
  if (!before.budget) return;
  const table = await budgetPrices(seriesId);
  const targetSec = seriesTargetSec(before);
  const autoModels = autoUnderBudget(table, before.models, before.budget.usd, targetSec);
  if (sameAuto(autoModels, before.budget.autoModels)) return;
  const series = await changeSeries(seriesId, (current) =>
    current.budget ? { budget: { ...current.budget, autoModels } } : {},
  );
  await video.followModels(seriesId);
  recordBudget(series, savedAnswer(series, table));
  await video.noteOverBudgetInSeries(seriesId);
}

export async function repickAllAutoModels(): Promise<void> {
  for (const series of (await getWorkspace()).series) {
    if (series.budget) await repickAutoModels(series.id);
  }
}

const newlyPicked = (before: SeriesModels | undefined, after: SeriesModels): ModelKind[] =>
  (Object.keys(after) as ModelKind[]).filter((kind) => after[kind] !== before?.[kind]);

export async function budgetChecked(
  current: Readonly<Series>,
  asked: SeriesChange,
): Promise<SeriesChange> {
  const budget = current.budget;
  const models = asked.models;
  const targetSec = asked.guide?.targetSec;
  if (!budget || (models === undefined && targetSec === undefined)) return asked;
  const table = await budgetPrices(current.id);
  const picked = models ?? current.models;
  const sec = targetSec ?? seriesTargetSec(current);
  const changedPicks = models ? newlyPicked(current.models, models) : [];
  const mustFit = targetSec !== undefined || changedPicks.length > 0;
  if (mustFit) assertLengthFits(table, picked, budget.usd, sec);
  return {
    ...asked,
    budget: { ...budget, autoModels: autoUnderBudget(table, picked, budget.usd, sec) },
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
  const made = await madeIn(series);
  const pricing = pricingOf(resolvedModels(picked), made, speaksIn(series.format));
  const allScripts = (await board.getBoard(sessionId)).scripts;
  const scripts = finishedScripts(allScripts).filter(stageable);
  const budgetUsd = series.budget?.usd ?? Number.POSITIVE_INFINITY;
  const lines = batchLines({
    scripts,
    jobOf: (id) => jobs.get(id),
    usdOfSeconds: (sec) => priceBeforeStagingUsd(pricing, sec, series.budget?.usd),
    seriesTargetSec: seriesTargetSec(series),
    places: seriesPlaces(series, ws.assets),
    budgetUsd,
    rates: made.rates,
  });
  return {
    series,
    jobs,
    lines,
    sent: new Set(committedIds(session, allScripts)),
    rates: made.rates,
  };
}

export async function batchBudget(sessionId: string): Promise<BatchBudget | null> {
  const { series, lines } = await priceLines(sessionId);
  return series.budget ? { budgetUsd: series.budget.usd, lines } : null;
}

function startedTags(job: VideoJob, budgetUsd: number | undefined, rates: ClipRates): string[] {
  const wait = job.status === "done" ? undefined : ceilingWait(job, rates);
  const next =
    job.ceilingUsd === undefined
      ? withCeilingFromBudget(job, budgetUsd, rates).ceilingUsd
      : undefined;
  return [
    job.ceilingUsd !== undefined ? `trần ${formatCost(job.ceilingUsd)}` : null,
    wait
      ? `đang chờ ở trần, cần thêm ${formatCost(wait.neededUsd)} để xong (continue_video hoặc stop_video)`
      : null,
    waitsForBudgetChoice(job, budgetUsd, rates)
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
  rates: ClipRates,
): string {
  if (started(job)) {
    const tags = startedTags(job, budgetUsd, rates);
    const { spent, underway, toMake } = batchItemParts({ priceUsd: line.usd, job }, rates);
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
  rates: ClipRates,
): string {
  const made = batchSpending(
    lines.map((l) => ({ priceUsd: l.usd, job: jobs.get(l.scriptId) })),
    budgetUsd,
    rates,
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
  const { series, jobs, lines, sent, rates } = await priceLines(sessionId);
  const ordered = await board.orderedScripts(sessionId);
  const numberOf = (id: string) => numberIn(ordered, id);
  const budget = series.budget;
  const sentLines = lines.filter((l) => sent.has(l.scriptId));
  const unsentLines = lines.filter((l) => !sent.has(l.scriptId));
  const batch = lines.length
    ? [
        lines
          .map((l) => lineText(numberOf(l.scriptId), l, jobs.get(l.scriptId), budget?.usd, rates))
          .join("\n"),
        sentLines.length ? sentBatchText(sentLines, jobs, budget?.usd, rates) : "",
        unsentLines.length ? unsentBatchText(unsentLines, budget?.usd) : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "Chưa có kịch bản nào để tính giá.";
  return `${await seriesPricesText(series.id, amountUsd)}\n\n${batch}`;
}

const lengthPrices = (table: BudgetPrices, picked: SeriesModels | undefined, usd?: number) =>
  GUIDE_LENGTH_CHOICES.map(
    (sec) => `${formatSeconds(sec)} ${formatCost(priceInEffect(table, picked, usd, sec))}`,
  ).join(", ");

function groupText(kind: ModelKind, id: string): string {
  const choice = modelChoice(kind, id);
  const note = choice && groupNote(choice);
  return note ? ` [${note}]` : "";
}

function factText(kind: ModelKind, id: string, rates: ClipRates): string {
  const fact = unitPriceFact(kind, id, rates);
  return fact ? `; ${fact}` : "";
}

function kindPricesText(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  kind: ModelKind,
  usd: number | undefined,
  seconds: number,
): string {
  const at = usd ?? Number.POSITIVE_INFINITY;
  const rows = kindRows(table, picked, kind, at, seconds).models.map(
    (row) =>
      `${modelName(kind, row.id)}${groupText(kind, row.id)} ${formatCost(row.priceUsd)} (${unitPriceLabel(kind, row.id, table.rates)}${factText(kind, row.id, table.rates)})${usd !== undefined && !row.fits ? " (vượt)" : ""}`,
  );
  return `- ${KIND_LABEL[kind]} (${kind}): ${rows.join(", ")}`;
}

function amountText(table: BudgetPrices, picked: SeriesModels | undefined, amountUsd: number) {
  const sec = longestSecWithin(amountUsd, table, picked);
  if (sec < SHORTEST_BUDGET_SEC)
    return `Với ${formatCost(amountUsd)}: không đủ cho video ngắn nhất.`;
  const models = modelsInEffect(table, picked, amountUsd, sec);
  const names = kindsOf(table)
    .map((kind) => modelName(kind, models[kind]))
    .join(", ");
  return `Với ${formatCost(amountUsd)}: dài nhất ${formatSeconds(sec)} (${names}).`;
}

function pricePerVideoText(
  table: BudgetPrices,
  picked: SeriesModels | undefined,
  usd: number | undefined,
  seconds: number,
): string {
  const priceUsd = priceInEffect(table, picked, usd, seconds);
  const price = `Giá mỗi video (như dòng Giá mỗi video ở trang series): khoảng ${formatCost(priceUsd)}`;
  if (usd === undefined) return `${price}.`;
  const against = `${price} / ${formatCost(usd)}`;
  if (fitsBudget(priceUsd, usd)) return `${against}, vừa ngân sách.`;
  const fix = budgetFix(table, picked, usd, seconds);
  const way =
    fix === null
      ? "không độ dài nào vừa, chỉ tăng ngân sách mới vừa"
      : "auto" in fix
        ? `để Tự động cho ${fix.auto.map((kind) => KIND_LABEL[kind]).join(", ")} (set_models với auto) thì vừa`
        : `rút độ dài series còn ${formatSeconds(fix.shortenTo)} (target_seconds) thì vừa`;
  return `${against}, vượt ngân sách; ${way}. Hỏi người dùng trước khi đổi.`;
}

export async function seriesPricesText(seriesId: string, amountUsd?: number): Promise<string> {
  const series = await seriesOf(seriesId);
  const table = await budgetPrices(seriesId);
  const targetSec = seriesTargetSec(series);
  const budget = series.budget;
  const saved = savedAnswer(series, table);
  const made = table.speaks
    ? "Thể loại này có nhân vật nói trên hình."
    : "Thể loại này không có nhân vật nói trên hình: lời do giọng đọc (chọn ở nhân vật), không có video nhân vật nói.";
  const head = budget
    ? `${series.name}: ngân sách mỗi video ${formatCost(budget.usd)}, trần khi tạo ${formatCost(ceilingOfBudget(budget.usd))}. Độ dài series ${targetSec} giây.`
    : `${series.name}: chưa đặt ngân sách. Độ dài series ${targetSec} giây.`;
  const inEffect = `Mô hình đang dùng: ${modelsInEffectText(table, saved)}. Đổi bằng set_models.\n${pricePerVideoText(table, series.models, budget?.usd, targetSec)}`;
  const lengths = `Giá một video theo độ dài, với mô hình đang dùng (Tự động chọn lại theo từng độ dài): ${lengthPrices(table, series.models, budget?.usd)}`;
  const kinds = kindsOf(table)
    .map((kind) => kindPricesText(table, series.models, kind, budget?.usd, targetSec))
    .join("\n");
  const perModel = `Giá một video ${targetSec} giây khi đổi mô hình của một loại (các loại khác giữ như đang dùng)${budget ? "; (vượt) là không vừa ngân sách, không chọn được" : ""}:\n${kinds}`;
  const amount = amountUsd ? `\n${amountText(table, series.models, amountUsd)}` : "";
  return `${head} ${made}\n${inEffect}\n\n${lengths}\n\n${perModel}${amount}\n(Giá học từ video đã làm.)`;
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
