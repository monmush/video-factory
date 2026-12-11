import { formatCost } from "../credits";
import { videoUntouched } from "../edit-in-place";
import type { Script } from "../ipc";
import { scriptSeconds } from "../pace";
import type { SeriesPlaces } from "../series-place";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { overBudget } from "./budget";
import { committedUsd } from "./ceiling";
import type { ClipRates } from "./clip-rates";
import { costToFinishUsd, stagedToMake } from "./estimate";

export interface BatchLine {
  scriptId: string;
  usd: number;
  exact: boolean;
  over: boolean;
  kept: boolean;
  fitted: boolean;
}

export const notMakingNow = (job: Pick<VideoJob, "status">) =>
  job.status !== "running" && job.status !== "waiting" && job.status !== "done";

export const beforeItsCeiling = (job: VideoJob) =>
  job.ceilingUsd === undefined && notMakingNow(job);

export const priceWithSpentUsd = (job: VideoJob, rates: ClipRates) =>
  committedUsd(job, rates) + (costToFinishUsd(job, rates) ?? 0);

export const mayKeepOverBudget = (job: VideoJob | null | undefined): job is VideoJob =>
  stagedToMake(job) && beforeItsCeiling(job);

export const fitsByStagingAgain = (job: VideoJob) => videoUntouched(job);

export const waitsForBudgetChoice = (
  job: VideoJob | null | undefined,
  budgetUsd: number | undefined,
  rates: ClipRates,
): job is VideoJob =>
  budgetUsd !== undefined &&
  mayKeepOverBudget(job) &&
  !job.keptOverBudget &&
  overBudget(priceWithSpentUsd(job, rates), budgetUsd);

export function overBudgetRefusal(job: VideoJob, budgetUsd: number, rates: ClipRates): string {
  const over = `${formatCost(priceWithSpentUsd(job, rates))} trên ${formatCost(budgetUsd)}`;
  return fitsByStagingAgain(job)
    ? `Video vượt ngân sách: ${over}. Chọn Đưa về ngân sách hoặc Giữ nguyên.`
    : `Video bắt đầu trước khi có ngân sách và vượt: đã chi ${formatCost(committedUsd(job, rates))}, tổng khoảng ${over}. Chọn Giữ nguyên để tạo tiếp.`;
}

export interface BatchBudget {
  budgetUsd: number;
  lines: BatchLine[];
}

export interface BatchLinesInput {
  scripts: readonly Script[];
  jobOf: (scriptId: string) => VideoJob | null | undefined;
  usdOfSeconds: (seconds: number) => number;
  seriesTargetSec: number;
  places: SeriesPlaces;
  budgetUsd: number;
  rates: ClipRates;
}

function priceOf(input: BatchLinesInput, script: Script): { usd: number; exact: boolean } {
  const job = input.jobOf(script.id);
  if (readyToMake(job, script, input.places)) {
    return { usd: costToFinishUsd(job, input.rates) ?? 0, exact: true };
  }
  return { usd: input.usdOfSeconds(scriptSeconds(script, input.seriesTargetSec)), exact: false };
}

export function batchLines(input: BatchLinesInput): BatchLine[] {
  return input.scripts.map((script) => {
    const { usd, exact } = priceOf(input, script);
    const job = input.jobOf(script.id);
    const kept = Boolean(exact && job?.keptOverBudget);
    const fitted = Boolean(exact && job?.fitToBudget);
    return {
      scriptId: script.id,
      usd,
      exact,
      over: overBudget(usd, input.budgetUsd),
      kept,
      fitted,
    };
  });
}

export interface BatchTotal {
  usd: number;
  capUsd: number;
  over: string[];
}

export function batchTotal(budget: BatchBudget, scriptIds: readonly string[]): BatchTotal {
  const lines = budget.lines.filter((l) => scriptIds.includes(l.scriptId));
  return {
    usd: lines.reduce((n, l) => n + l.usd, 0),
    capUsd: lines.length * budget.budgetUsd,
    over: lines.filter((l) => l.over && !l.kept).map((l) => l.scriptId),
  };
}
