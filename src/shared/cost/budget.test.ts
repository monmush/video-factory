import { describe, expect, it } from "vitest";
import { plannedJob, running, WAN_3_MODELS, withVoices } from "../job.fixture";
import type { ModelKind } from "../models";
import { withoutOldSeriesFields } from "../saved-series";
import { followSeriesModels } from "../video-job";
import {
  autoUnderBudget,
  budgetPricesOf,
  budgetTooSmall,
  kindRows,
  kindsOverBudget,
  lengthForBudget,
  modelsInEffect,
  priceInEffect,
  type SeriesBudget,
  seriesPickedModels,
  shortestVideoUsd,
  startingCeilingUsd,
} from "./budget";
import { batchTotal, waitsForBudgetChoice } from "./budget-batch";
import { tighterLimits } from "./director-limits";
import { costToFinishUsd, takenFromMaterial } from "./estimate";

type PerSec = Partial<Record<ModelKind, Record<string, number>>>;

const pricesOf = (speaks: boolean, perSec: PerSec) =>
  budgetPricesOf(speaks, (kind, models) => perSec[kind]?.[models[kind]] ?? 0, 0);

const SPEAKING_COSTS_MOST: PerSec = {
  speech: {
    "happy-wan": 0.45,
    "minimax-h3-max-turbo": 0.3,
    "veo-3-1-lite": 0.2,
    "gemini-omni-flash": 0.1,
  },
  motion: {
    "happy-wan": 0.05,
    "minimax-h3-max-turbo": 0.04,
    "veo-3-1-lite": 0.03,
    "gemini-omni-flash": 0.02,
  },
};

const TALKING = pricesOf(true, SPEAKING_COSTS_MOST);
const NARRATED = pricesOf(false, SPEAKING_COSTS_MOST);

describe("Tự động under a budget", () => {
  it("steps down the kind that costs most first and keeps the best of the others", () => {
    expect(autoUnderBudget(TALKING, {}, 8, 20)).toEqual({
      image: "gpt-image",
      speech: "minimax-h3-max-turbo",
      motion: "happy-wan",
      sound: "sound-effects-v3",
    });
    expect(modelsInEffect(TALKING, {}, 30, 20).speech).toBe("happy-wan");
  });

  it("moves only the kinds on Tự động and keeps what was picked by hand", () => {
    const picked = { speech: "happy-wan" as const };
    expect(modelsInEffect(TALKING, picked, 8, 20).speech).toBe("happy-wan");
    expect(priceInEffect(TALKING, picked, 8, 20)).toBeGreaterThan(8);
    expect(kindsOverBudget(TALKING, picked, 8, 20)).toEqual(["speech"]);
  });

  it("dims a model that would put the video over budget and always offers Tự động", () => {
    const rows = kindRows(TALKING, {}, "speech", 8, 20);
    const fits = Object.fromEntries(rows.models.map((r) => [r.id, r.fits]));
    expect(fits["happy-wan"]).toBe(false);
    expect(fits["gemini-omni-flash"]).toBe(true);
    expect(rows.auto).toMatchObject({ id: "minimax-h3-max-turbo", fits: true });
  });
});

describe("a format without talking clips", () => {
  it("leaves the talking-video model out of the price and the choices", () => {
    expect(priceInEffect(NARRATED, { speech: "happy-wan" }, 8, 20)).toBeCloseTo(20 * 0.05);
    expect(kindRows(NARRATED, {}, "speech", 8, 20).models).toEqual([]);
    expect(kindsOverBudget(NARRATED, { speech: "happy-wan" }, 0.5, 20)).toEqual([]);
  });
});

describe("a series saved while the budget held the talking-video model", () => {
  const saved = (budget: object) =>
    withoutOldSeriesFields({
      id: "s",
      models: { image: "nano-banana-pro" },
      budget: budget as SeriesBudget,
    });

  it("keeps a model picked in the budget panel as picked in the series' models", () => {
    const series = saved({ usd: 2.5, model: "veo-3-1-lite", auto: false });
    expect(series.models).toEqual({ image: "nano-banana-pro", speech: "veo-3-1-lite" });
    expect(series.budget?.usd).toBe(2.5);
    expect(seriesPickedModels(series)).toMatchObject({
      image: "nano-banana-pro",
      speech: "veo-3-1-lite",
    });
  });

  it("leaves a budget on Tự động with nothing picked, following its last pick until repicked", () => {
    const series = saved({ usd: 2.5, model: "gemini-omni-flash", auto: true });
    expect(series.models).toEqual({ image: "nano-banana-pro" });
    expect(seriesPickedModels(series)).toEqual({
      image: "nano-banana-pro",
      speech: "gemini-omni-flash",
      motion: "gemini-omni-flash",
    });
  });

  it("reads a budget saved the new way back unchanged", () => {
    const budget = { usd: 3, autoModels: { speech: "veo-3-1-lite" } };
    expect(saved(budget).budget).toEqual(budget);
  });
});

describe("what a budget allows", () => {
  it("refuses a budget below the shortest video on the cheapest models Tự động reaches", () => {
    expect(shortestVideoUsd(TALKING)).toBeCloseTo(15 * 0.1);
    expect(budgetTooSmall(1.4, TALKING)).toBe(true);
    expect(budgetTooSmall(2, TALKING)).toBe(false);
  });

  it("keeps the series length when it fits, else the longest length that does", () => {
    expect(lengthForBudget(3, 20, TALKING)).toBe(20);
    expect(lengthForBudget(3, 45, TALKING)).toBe(20);
    expect(lengthForBudget(3, 20, TALKING, { speech: "happy-wan" })).toBeNull();
  });

  it("starts a video kept over budget from its own price", () => {
    expect(startingCeilingUsd(2, 2.6, false)).toBeCloseTo(2.6);
    expect(startingCeilingUsd(2, 2.6, true)).toBeCloseTo(3.38);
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

  it("forgets it was brought to the budget once its models change", () => {
    const fitted = { ...job, fitToBudget: true as const };
    expect(followSeriesModels(fitted, job.models).fitToBudget).toBe(true);
    expect(followSeriesModels(fitted, { speech: "happy-wan" }).fitToBudget).toBeUndefined();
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
