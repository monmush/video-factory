import type { VideoJob } from "../video-job";
import { startingCeilingUsd } from "./budget";
import { beforeItsCeiling, priceWithSpentUsd, waitsForBudgetChoice } from "./budget-batch";
import { cannotGoOnUnderCeiling, heldBeforeGoingOn } from "./ceiling";
import type { ClipRates } from "./clip-rates";

export type BudgetStart =
  | { kind: "go"; job: VideoJob }
  | { kind: "over-budget" }
  | { kind: "held"; job: VideoJob };

const ceilingNow = (job: VideoJob, budgetUsd: number, rates: ClipRates) =>
  startingCeilingUsd(budgetUsd, priceWithSpentUsd(job, rates), Boolean(job.keptOverBudget));

export function withCeilingFromBudget(
  job: VideoJob,
  budgetUsd: number | undefined,
  rates: ClipRates,
): VideoJob {
  if (budgetUsd === undefined || !beforeItsCeiling(job)) return job;
  return { ...job, ceilingUsd: ceilingNow(job, budgetUsd, rates) };
}

export function ceilingOnRelaunch(
  job: VideoJob,
  budgetUsd: number | undefined,
  rates: ClipRates,
): VideoJob {
  if (budgetUsd === undefined || job.ceilingUsd !== undefined || job.status === "done") return job;
  return { ...job, ceilingUsd: ceilingNow(job, budgetUsd, rates) };
}

export function startUnderBudget(
  job: VideoJob,
  budgetUsd: number | undefined,
  rates: ClipRates,
): BudgetStart {
  if (waitsForBudgetChoice(job, budgetUsd, rates)) return { kind: "over-budget" };
  const ceilinged = withCeilingFromBudget(job, budgetUsd, rates);
  if (cannotGoOnUnderCeiling(ceilinged, rates)) {
    return { kind: "held", job: heldBeforeGoingOn(ceilinged, rates) };
  }
  return { kind: "go", job: ceilinged };
}
