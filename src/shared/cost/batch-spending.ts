import type { VideoJob } from "../video-job";
import { fitsBudget } from "./budget";
import { committedUsd } from "./ceiling";
import { spentUsd } from "./charges";
import type { ClipRates } from "./clip-rates";
import { costToFinishUsd } from "./estimate";

export interface BatchItem {
  priceUsd: number;
  job: VideoJob | null | undefined;
}

export interface BatchSpending {
  counted: number;
  madeBeforeBudget: number;
  spentUsd: number;
  underwayUsd: number;
  toMakeUsd: number;
  totalUsd: number;
  capUsd: number;
  settled: boolean;
  done: number;
  inside: number;
}

export const started = (job: VideoJob | null | undefined): job is VideoJob =>
  Boolean(job && job.status !== "idle");

const madeUnderBudget = (job: VideoJob) => job.ceilingUsd !== undefined;

const goesOn = (job: VideoJob) =>
  job.status !== "done" && job.status !== "failed" && !(job.status === "stopped" && !job.atCeiling);

const settledStatus = (job: VideoJob | null | undefined) =>
  started(job) &&
  !job.atCeiling &&
  (job.status === "done" || job.status === "stopped" || job.status === "failed");

export function batchItemParts({ priceUsd, job }: BatchItem, rates: ClipRates) {
  if (!started(job)) return { spent: 0, underway: 0, toMake: priceUsd };
  const spent = spentUsd(job);
  return {
    spent,
    underway: committedUsd(job, rates) - spent,
    toMake: goesOn(job) ? (costToFinishUsd(job, rates) ?? 0) : 0,
  };
}

export function batchSpending(
  items: readonly BatchItem[],
  budgetUsd: number | undefined,
  rates: ClipRates,
): BatchSpending {
  const counts = (item: BatchItem) =>
    budgetUsd === undefined || !started(item.job) || madeUnderBudget(item.job);
  const counted = items.filter(counts);
  const parts = counted.map((item) => batchItemParts(item, rates));
  const sum = (pick: (p: (typeof parts)[number]) => number) =>
    parts.reduce((n, p) => n + pick(p), 0);
  const spent = sum((p) => p.spent);
  const underway = sum((p) => p.underway);
  const toMake = sum((p) => p.toMake);
  const made = counted.flatMap((item) => (started(item.job) ? [item.job] : []));
  const done = made.filter((j) => j.status === "done");
  return {
    counted: counted.length,
    madeBeforeBudget: items.length - counted.length,
    spentUsd: spent,
    underwayUsd: underway,
    toMakeUsd: toMake,
    totalUsd: spent + underway + toMake,
    capUsd: budgetUsd === undefined ? 0 : counted.length * budgetUsd,
    settled: made.length > 0 && items.every((item) => settledStatus(item.job)),
    done: done.length,
    inside:
      budgetUsd === undefined
        ? done.length
        : done.filter((j) => fitsBudget(spentUsd(j), budgetUsd)).length,
  };
}
