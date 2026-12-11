import { describe, expect, it } from "vitest";
import { finished, NOW, plannedJob, running, withVoices } from "../job.fixture";
import { nextActions, type VideoJob } from "../video-job";
import { sendsRequest } from "../video-queue";
import { batchSpending } from "./batch-spending";
import { heldAtCeiling } from "./ceiling";
import { NO_MEASURED_RATES } from "./clip-rates";
import { costToFinishUsd } from "./estimate";

const charged = (job: VideoJob, usd: number): VideoJob => ({
  ...job,
  charges: [{ kind: "speech" as const, step: "speech", usd, billed: true, at: NOW }],
});

const BUDGET = 2;

const underBudget = charged({ ...finished(), ceilingUsd: 2.6 }, 1.9);
const beforeBudget = charged(finished(), 7);
const keptOver = charged({ ...finished(), ceilingUsd: 3.9, keptOverBudget: true }, 2.8);
const notStarted = plannedJob();
const goingOn = charged({ ...running(withVoices(plannedJob())), ceilingUsd: 2.6 }, 0.5);
const goingOnPlanned = { ...goingOn, ceilingUsd: 0.6 };
const sends = nextActions(goingOnPlanned, new Set()).filter((a) => sendsRequest(goingOnPlanned, a));
const atCeiling = heldAtCeiling(goingOnPlanned, sends, NOW, NO_MEASURED_RATES);

describe("the batch counted against the budget", () => {
  const items = [
    { priceUsd: 0, job: underBudget },
    { priceUsd: 0, job: beforeBudget },
    { priceUsd: 0, job: keptOver },
    { priceUsd: 1.7, job: notStarted },
    { priceUsd: 0, job: goingOn },
    { priceUsd: 0, job: atCeiling },
  ];
  const made = batchSpending(items, BUDGET, NO_MEASURED_RATES);

  it("counts videos made under a budget and those not started, never those made before it", () => {
    expect(made.counted).toBe(5);
    expect(made.madeBeforeBudget).toBe(1);
    expect(made.capUsd).toBe(10);
    expect(made.spentUsd).toBeCloseTo(1.9 + 2.8 + 0.5 + 0.5);
  });

  it("adds what is still to make for videos that go on and the price of those not started", () => {
    const goingOnLeft = costToFinishUsd(goingOn, NO_MEASURED_RATES) ?? 0;
    const atCeilingLeft = costToFinishUsd(atCeiling, NO_MEASURED_RATES) ?? 0;
    expect(atCeiling.atCeiling).toBeDefined();
    expect(made.toMakeUsd).toBeCloseTo(1.7 + goingOnLeft + atCeilingLeft);
    expect(made.totalUsd).toBeCloseTo(made.spentUsd + made.underwayUsd + made.toMakeUsd);
  });

  it("says how many finished inside the budget only once nothing is left going", () => {
    expect(made.settled).toBe(false);
    const ended = batchSpending(
      [
        { priceUsd: 0, job: underBudget },
        { priceUsd: 0, job: keptOver },
        { priceUsd: 0, job: { ...goingOn, status: "stopped" } },
      ],
      BUDGET,
      NO_MEASURED_RATES,
    );
    expect(ended).toMatchObject({ settled: true, done: 2, inside: 1 });
    expect(ended.totalUsd).toBeCloseTo(1.9 + 2.8 + 0.5);
  });
});
