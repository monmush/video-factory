import type { Script } from "../ipc";
import { scriptSeconds } from "../pace";
import { readyToMake } from "../staging-status";
import type { VideoJob } from "../video-job";
import { fitsBudget, overBudget } from "./budget";
import { spentUsd } from "./charges";
import { costToFinishUsd } from "./estimate";

export interface BatchLine {
  scriptId: string;
  usd: number;
  exact: boolean;
  over: boolean;
  kept: boolean;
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
    const kept = Boolean(exact && input.jobOf(script.id)?.keptOverBudget);
    return { scriptId: script.id, usd, exact, over: overBudget(usd, input.budgetUsd), kept };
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

export function madeAgainstBudget(jobs: readonly VideoJob[], budgetUsd: number): MadeAgainstBudget {
  const started = jobs.filter((j) => j.status !== "idle");
  const done = started.filter((j) => j.status === "done");
  return {
    spentUsd: started.reduce((n, j) => n + spentUsd(j), 0),
    capUsd: jobs.length * budgetUsd,
    settled: started.length > 0 && started.every(settledStatus),
    done: done.length,
    inside: done.filter((j) => fitsBudget(spentUsd(j), budgetUsd)).length,
  };
}
