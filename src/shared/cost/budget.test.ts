import { describe, expect, it } from "vitest";
import { finished, NOW, plannedJob, running, WAN_3_MODELS, withVoices } from "../job.fixture";
import { nextActions, type VideoJob } from "../video-job";
import { sendsRequest } from "../video-queue";
import {
  autoModel,
  budgetTooSmall,
  lengthForBudget,
  type PerSecByModel,
  seriesPickedModels,
  shortestVideoUsd,
  startingCeilingUsd,
} from "./budget";
import { batchTotal, madeAgainstBudget, waitsForBudgetChoice } from "./budget-batch";
import { continuedPastCeiling, heldAtCeiling, sendPriceUsd, withinCeiling } from "./ceiling";
import { tighterLimits } from "./director-limits";
import { costToFinishUsd, takenFromMaterial } from "./estimate";

const TABLE: PerSecByModel = {
  "happy-wan": 0.22,
  "minimax-h3-max-turbo": 0.14,
  "veo-3-1-lite": 0.11,
  "gemini-omni-flash": 0.07,
};

describe("Tự động under a budget", () => {
  it("takes the best model whose price at the series length fits", () => {
    expect(autoModel(4, 20, TABLE)).toBe("minimax-h3-max-turbo");
    expect(autoModel(2, 25, TABLE)).toBe("gemini-omni-flash");
    expect(autoModel(10, 30, TABLE)).toBe("happy-wan");
  });

  it("takes the cheapest when none fits", () => {
    expect(autoModel(0.5, 30, TABLE)).toBe("gemini-omni-flash");
  });

  it("keeps a speaking model picked by hand", () => {
    const series = {
      models: { speech: "wan-3" as const },
      budget: { usd: 2, model: "gemini-omni-flash" as const },
    };
    expect(seriesPickedModels(series)).toEqual({ speech: "wan-3", motion: "gemini-omni-flash" });
    expect(seriesPickedModels({ models: { speech: "wan-3" } })).toEqual({ speech: "wan-3" });
  });
});

describe("what a budget allows", () => {
  it("refuses a budget below the shortest video on the cheapest model", () => {
    expect(shortestVideoUsd(TABLE)).toBeCloseTo(15 * 0.07);
    expect(budgetTooSmall(1, TABLE)).toBe(true);
    expect(budgetTooSmall(1.1, TABLE)).toBe(false);
  });

  it("keeps the series length when it fits, else the longest length that does", () => {
    expect(lengthForBudget(2, 25, TABLE)).toBe(25);
    expect(lengthForBudget(2, 45, TABLE)).toBe(15);
    expect(lengthForBudget(10, 210, TABLE)).toBe(120);
    expect(lengthForBudget(15, 30, TABLE)).toBe(30);
  });

  it("starts a video kept over budget from its own price", () => {
    expect(startingCeilingUsd(2, 2.6, false)).toBeCloseTo(2.6);
    expect(startingCeilingUsd(2, 2.6, true)).toBeCloseTo(3.38);
  });
});

const sendsOf = (job: VideoJob) => nextActions(job, new Set()).filter((a) => sendsRequest(job, a));

describe("the ceiling while making", () => {
  const job = running(withVoices(plannedJob()));
  const sends = sendsOf(job);
  const first = sends[0];

  it("lets every step through without a ceiling", () => {
    expect(sends.length).toBeGreaterThan(0);
    expect(withinCeiling(job, [...sends, ...sends]).held).toEqual([]);
  });

  it("holds the steps that would pass the ceiling, counting the ones let through before", () => {
    if (!first) throw new Error("no send");
    const capped = { ...job, ceilingUsd: sendPriceUsd(job, first) };
    const pass = withinCeiling(capped, [first, first]);
    expect(pass.allowed).toEqual([first]);
    expect(pass.held).toEqual([first]);
  });

  it("counts sends still underway before letting another through", () => {
    if (!first) throw new Error("no send");
    const capped = { ...job, ceilingUsd: sendPriceUsd(job, first) * 1.5 };
    expect(withinCeiling(capped, [first]).allowed).toEqual([first]);
    expect(withinCeiling(capped, [first], sendPriceUsd(job, first)).held).toEqual([first]);
  });

  it("waits at the ceiling for the amount still needed, and Tiếp tục raises it by that much", () => {
    const capped = { ...job, ceilingUsd: 0.1 };
    const held = heldAtCeiling(capped, "2026-12-09T10:00:00.000Z");
    expect(held.status).toBe("stopped");
    expect(held.atCeiling?.neededUsd).toBeCloseTo((costToFinishUsd(job) ?? 0) - 0.1);
    const going = continuedPastCeiling(held, "2026-12-09T10:01:00.000Z");
    expect(going.status).toBe("waiting");
    expect(going.atCeiling).toBeUndefined();
    expect(going.ceilingUsd).toBeCloseTo(costToFinishUsd(job) ?? 0);
  });
});

describe("a staged video over budget", () => {
  const job = plannedJob();
  const exact = costToFinishUsd(job) ?? 0;
  const moving = job.shots.filter((s) => s.route === "motion");

  it("gives up moving seconds before pictures", () => {
    const slightly = tighterLimits(job, WAN_3_MODELS, exact - 0.01);
    const pictures = job.frames.filter((f) => !takenFromMaterial(f)).length;
    expect(moving.length).toBeGreaterThan(0);
    expect(slightly.pictures).toBe(pictures);
    expect(slightly.movingSec).toBeLessThan(tighterLimits(job, WAN_3_MODELS, exact).movingSec);
  });

  it("keeps one picture however small the budget", () => {
    expect(tighterLimits(job, WAN_3_MODELS, 0)).toEqual({ pictures: 1, movingSec: 0 });
  });
});

describe("a staged video over budget before it starts", () => {
  const job = plannedJob();
  const exact = costToFinishUsd(job) ?? 0;

  it("waits for the operator's choice instead of starting", () => {
    expect(waitsForBudgetChoice(job, exact - 0.5)).toBe(true);
    expect(waitsForBudgetChoice(job, exact + 0.5)).toBe(false);
    expect(waitsForBudgetChoice(job, undefined)).toBe(false);
  });

  it("starts once kept, and a video already started is never held back by it", () => {
    expect(waitsForBudgetChoice({ ...job, keptOverBudget: true }, exact - 0.5)).toBe(false);
    expect(waitsForBudgetChoice(running(withVoices(job)), exact - 0.5)).toBe(false);
  });
});

describe("the batch against its budget", () => {
  const line = (scriptId: string, usd: number, over: boolean, kept = false) => ({
    scriptId,
    usd,
    exact: true,
    over,
    kept,
    fitted: false,
  });
  const budget = {
    budgetUsd: 2,
    lines: [line("a", 1.8, false), line("b", 2.6, true), line("c", 2.4, true, true)],
  };

  it("adds only the scripts shown and leaves out the ones kept over budget", () => {
    const total = batchTotal(budget, ["a", "b", "c"]);
    expect(total.usd).toBeCloseTo(6.8);
    expect(total.capUsd).toBe(6);
    expect(total.over).toEqual(["b"]);
    expect(batchTotal(budget, ["a"]).over).toEqual([]);
  });
});

describe("the videos made against the budget", () => {
  const paid = (usd: number): VideoJob => ({
    ...finished(),
    ceilingUsd: 2.6,
    charges: [{ kind: "speech" as const, step: "speech", usd, billed: true, at: NOW }],
  });

  it("counts the finished videos inside the budget once none waits at its ceiling", () => {
    const made = madeAgainstBudget([paid(1.9), paid(2.4)], 2);
    expect(made).toMatchObject({ settled: true, done: 2, inside: 1, capUsd: 4 });
    expect(made.spentUsd).toBeCloseTo(4.3);
    const waiting = heldAtCeiling({ ...running(withVoices(plannedJob())), ceilingUsd: 0.1 }, NOW);
    expect(madeAgainstBudget([paid(1.9), waiting], 2).settled).toBe(false);
  });

  it("waits for the videos not started yet before saying how many stayed inside", () => {
    const made = madeAgainstBudget([paid(1.9), plannedJob()], 2);
    expect(made.settled).toBe(false);
    expect(made.capUsd).toBe(4);
  });

  it("leaves out videos made before the series had a budget", () => {
    const { ceilingUsd: _, ...before } = paid(7);
    const made = madeAgainstBudget([paid(1.9), before], 2);
    expect(made.spentUsd).toBeCloseTo(1.9);
    expect(made).toMatchObject({ capUsd: 2, done: 1, inside: 1 });
  });
});
