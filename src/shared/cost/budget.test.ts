import { describe, expect, it } from "vitest";
import { plannedJob, running, withVoices } from "../job.fixture";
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
import { continuedPastCeiling, heldAtCeiling, sendPriceUsd, withinCeiling } from "./ceiling";
import { costToFinishUsd } from "./estimate";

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
    expect(lengthForBudget(2, 45, TABLE)).toBe(25);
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
