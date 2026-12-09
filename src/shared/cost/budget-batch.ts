import { formatCost } from "../credits";
import { videoUntouched } from "../edit-in-place";
import type { Script } from "../ipc";
import { scriptSeconds } from "../pace";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { fitsBudget, overBudget } from "./budget";
import { committedUsd } from "./ceiling";
import { spentUsd } from "./charges";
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

export const priceWithSpentUsd = (job: VideoJob) => committedUsd(job) + (costToFinishUsd(job) ?? 0);

export const mayKeepOverBudget = (job: VideoJob | null | undefined): job is VideoJob =>
  stagedToMake(job) && beforeItsCeiling(job);

export const fitsByStagingAgain = (job: VideoJob) => videoUntouched(job);

export const waitsForBudgetChoice = (
  job: VideoJob | null | undefined,
  budgetUsd: number | undefined,
): job is VideoJob =>
  budgetUsd !== undefined &&
  mayKeepOverBudget(job) &&
  !job.keptOverBudget &&
  overBudget(priceWithSpentUsd(job), budgetUsd);

export function overBudgetRefusal(job: VideoJob, budgetUsd: number): string {
  const over = `${formatCost(priceWithSpentUsd(job))} trên ${formatCost(budgetUsd)}`;
  return fitsByStagingAgain(job)
    ? `Video vượt ngân sách: ${over}. Chọn Đưa về ngân sách hoặc Giữ nguyên.`
    : `Video bắt đầu trước khi có ngân sách và vượt: đã chi ${formatCost(committedUsd(job))}, tổng khoảng ${over}. Chọn Giữ nguyên để tạo tiếp.`;
}

export interface BatchBudget {
  budgetUsd: number;
  lines: BatchLine[];
}

export interface BatchLinesInput {
  scripts: readonly Script[];
  jobOf: (scriptId: string) => VideoJob | null | undefined;
  usdPerSec: number;
  seriesTargetSec: number;
  seriesPlaceId: string | null;
  budgetUsd: number;
}

function priceOf(input: BatchLinesInput, script: Script): { usd: number; exact: boolean } {
  const job = input.jobOf(script.id);
  if (readyToMake(job, script, input.seriesPlaceId)) {
    return { usd: costToFinishUsd(job) ?? 0, exact: true };
  }
  return { usd: scriptSeconds(script, input.seriesTargetSec) * input.usdPerSec, exact: false };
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

export interface MadeAgainstBudget {
  spentUsd: number;
  capUsd: number;
  settled: boolean;
  done: number;
  inside: number;
}

const settledStatus = (job: VideoJob) =>
  !job.atCeiling && (job.status === "done" || job.status === "stopped" || job.status === "failed");

const madeUnderBudget = (job: VideoJob) => job.ceilingUsd !== undefined;

export function madeAgainstBudget(jobs: readonly VideoJob[], budgetUsd: number): MadeAgainstBudget {
  const counted = jobs.filter((j) => madeUnderBudget(j) || j.status === "idle");
  const made = counted.filter(madeUnderBudget);
  const done = made.filter((j) => j.status === "done");
  return {
    spentUsd: made.reduce((n, j) => n + spentUsd(j), 0),
    capUsd: counted.length * budgetUsd,
    settled: made.length > 0 && jobs.every(settledStatus),
    done: done.length,
    inside: done.filter((j) => fitsBudget(spentUsd(j), budgetUsd)).length,
  };
}
