import type { VideoJob } from "../video-job";
import { startingCeilingUsd } from "./budget";
import { beforeItsCeiling, priceWithSpentUsd, waitsForBudgetChoice } from "./budget-batch";
import { cannotGoOnUnderCeiling, heldBeforeGoingOn } from "./ceiling";

export type BudgetStart =
  | { kind: "go"; job: VideoJob }
  | { kind: "over-budget" }
  | { kind: "held"; job: VideoJob };

const ceilingNow = (job: VideoJob, budgetUsd: number) =>
  startingCeilingUsd(budgetUsd, priceWithSpentUsd(job), Boolean(job.keptOverBudget));

export function withCeilingFromBudget(job: VideoJob, budgetUsd: number | undefined): VideoJob {
  if (budgetUsd === undefined || !beforeItsCeiling(job)) return job;
  return { ...job, ceilingUsd: ceilingNow(job, budgetUsd) };
}

export function ceilingOnRelaunch(job: VideoJob, budgetUsd: number | undefined): VideoJob {
  if (budgetUsd === undefined || job.ceilingUsd !== undefined || job.status === "done") return job;
  return { ...job, ceilingUsd: ceilingNow(job, budgetUsd) };
}

export function startUnderBudget(job: VideoJob, budgetUsd: number | undefined): BudgetStart {
  if (waitsForBudgetChoice(job, budgetUsd)) return { kind: "over-budget" };
  const ceilinged = withCeilingFromBudget(job, budgetUsd);
  if (cannotGoOnUnderCeiling(ceilinged)) return { kind: "held", job: heldBeforeGoingOn(ceilinged) };
  return { kind: "go", job: ceilinged };
}
