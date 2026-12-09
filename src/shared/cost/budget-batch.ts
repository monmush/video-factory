import { formatCost } from "../credits";
import { videoUntouched } from "../edit-in-place";
import type { Script } from "../ipc";
import { scriptSeconds } from "../pace";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { fitsBudget, overBudget } from "./budget";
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

export const waitsForBudgetChoice = (
  job: VideoJob | null | undefined,
  budgetUsd: number | undefined,
): job is VideoJob =>
  budgetUsd !== undefined &&
  stagedToMake(job) &&
  videoUntouched(job) &&
  !job.keptOverBudget &&
  overBudget(costToFinishUsd(job) ?? 0, budgetUsd);

export const overBudgetRefusal = (job: VideoJob, budgetUsd: number) =>
  `Video vượt ngân sách: ${formatCost(costToFinishUsd(job) ?? 0)} trên ${formatCost(budgetUsd)}. Chọn Đưa về ngân sách hoặc Giữ nguyên.`;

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
