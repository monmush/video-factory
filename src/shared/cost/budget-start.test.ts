import { describe, expect, it } from "vitest";
import { finished, plannedJob, running } from "../job.fixture";
import type { VideoJob } from "../video-job";
import { ceilingOfBudget } from "./budget";
import { ceilingOnRelaunch, startUnderBudget } from "./budget-start";
import { continuedPastCeiling, stoppedAtCeiling } from "./ceiling";
import { withCharge } from "./charges";
import { NO_MEASURED_RATES } from "./clip-rates";
import { costToFinishUsd } from "./estimate";

const AT = "2026-12-09T10:00:00.000Z";

const spent = (job: VideoJob, usd: number): VideoJob =>
  withCharge(job, { at: AT, kind: "still", step: "frame:1", usd, billed: true });

const stoppedBeforeBudget = (spentUsd: number): VideoJob => ({
  ...spent(plannedJob(), spentUsd),
  status: "stopped",
});

const rest = costToFinishUsd(plannedJob(), NO_MEASURED_RATES) ?? 0;

describe("the ceiling a video gets when it starts or goes on", () => {
  it("gives a video stopped before the budget the budget's ceiling when what it spent and still needs fits", () => {
    const budget = 0.5 + rest + 1;
    const start = startUnderBudget(stoppedBeforeBudget(0.5), budget, NO_MEASURED_RATES);
    expect(start).toMatchObject({ kind: "go", job: { ceilingUsd: ceilingOfBudget(budget) } });
  });

  it("counts what the video already spent, so one that only fits without it waits for the operator", () => {
    const budget = rest + 0.2;
    expect(startUnderBudget(stoppedBeforeBudget(0), budget, NO_MEASURED_RATES).kind).toBe("go");
    expect(startUnderBudget(stoppedBeforeBudget(1), budget, NO_MEASURED_RATES).kind).toBe(
      "over-budget",
    );
  });

  it("gives a video kept over budget a ceiling above what it spent and still needs", () => {
    const kept = { ...stoppedBeforeBudget(1), keptOverBudget: true as const };
    const start = startUnderBudget(kept, rest, NO_MEASURED_RATES);
    expect(start).toMatchObject({ kind: "go", job: { ceilingUsd: ceilingOfBudget(1 + rest) } });
  });

  it("holds a video stopped at its ceiling with the price to go on, instead of starting it", () => {
    const atCeiling: VideoJob = { ...stoppedBeforeBudget(1), ceilingUsd: 1 + rest / 2 };
    const start = startUnderBudget(atCeiling, 100, NO_MEASURED_RATES);
    if (start.kind !== "held") throw new Error(`expected held, got ${start.kind}`);
    const needed = start.job.atCeiling?.neededUsd ?? 0;
    expect(needed).toBeGreaterThanOrEqual(rest / 2);
    expect(needed).toBeLessThan(rest / 2 + 0.01 + 1e-9);
    const continued: VideoJob = { ...continuedPastCeiling(start.job, AT), status: "stopped" };
    expect(startUnderBudget(continued, 100, NO_MEASURED_RATES).kind).toBe("go");
    expect(startUnderBudget(stoppedAtCeiling(start.job), 100, NO_MEASURED_RATES).kind).toBe("held");
  });

  it("keeps the ceiling a video already has when the budget changes", () => {
    const capped: VideoJob = { ...stoppedBeforeBudget(0), ceilingUsd: rest * 2 };
    expect(startUnderBudget(capped, rest / 10, NO_MEASURED_RATES)).toMatchObject({
      kind: "go",
      job: { ceilingUsd: rest * 2 },
    });
  });

  it("gives a video the app goes on making after a relaunch a ceiling, so the runner holds it there", () => {
    const making = running(stoppedBeforeBudget(1));
    expect(ceilingOnRelaunch(making, rest, NO_MEASURED_RATES)).toMatchObject({
      ceilingUsd: ceilingOfBudget(rest),
    });
    const capped: VideoJob = { ...making, ceilingUsd: 3 };
    expect(ceilingOnRelaunch(capped, rest, NO_MEASURED_RATES)).toBe(capped);
  });

  it("leaves videos alone without a budget, and running or finished ones", () => {
    const stopped = stoppedBeforeBudget(1);
    expect(startUnderBudget(stopped, undefined, NO_MEASURED_RATES)).toEqual({
      kind: "go",
      job: stopped,
    });
    const making = running(stoppedBeforeBudget(1));
    expect(startUnderBudget(making, 0.01, NO_MEASURED_RATES)).toEqual({ kind: "go", job: making });
    const done = finished();
    expect(startUnderBudget(done, 0.01, NO_MEASURED_RATES)).toEqual({ kind: "go", job: done });
  });
});
