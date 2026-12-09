import { describe, expect, it } from "vitest";
import { plannedJob, running, WAN_3_MODELS, withVoices } from "../job.fixture";
import { AUTO_MODELS } from "../models";
import { speechChosenInBudget } from "../saved-series";
import { followSeriesModels } from "../video-job";
import {
  autoModel,
  type BudgetModelId,
  type BudgetPrices,
  budgetTooSmall,
  choiceAfterBudget,
  choiceThatFits,
  lengthForBudget,
  seriesPickedModels,
  shortestVideoUsd,
  startingCeilingUsd,
} from "./budget";
import { batchTotal, waitsForBudgetChoice } from "./budget-batch";
import { tighterLimits } from "./director-limits";
import { costToFinishUsd, takenFromMaterial } from "./estimate";

const speakingOnly = (speech: number) => ({
  models: AUTO_MODELS,
  perSec: { image: 0, speech, motion: 0, sound: 0 },
});

const TABLE: BudgetPrices = {
  "happy-wan": speakingOnly(0.22),
  "minimax-h3-max-turbo": speakingOnly(0.14),
  "veo-3-1-lite": speakingOnly(0.11),
  "gemini-omni-flash": speakingOnly(0.07),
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
});

describe("the speaking model after the amount changes", () => {
  it("is Tự động when no model is given, whatever the series had before", () => {
    expect(choiceAfterBudget(undefined, undefined, 4, 20, TABLE)).toEqual({
      choice: null,
      droppedPick: null,
    });
    expect(
      choiceAfterBudget(undefined, { model: "happy-wan", auto: true }, 10, 20, TABLE).choice,
    ).toBeNull();
  });

  it("keeps a model picked by hand while it still fits", () => {
    const picked = { model: "veo-3-1-lite" as const, auto: false };
    expect(choiceAfterBudget(undefined, picked, 3, 20, TABLE)).toEqual({
      choice: "veo-3-1-lite",
      droppedPick: null,
    });
  });

  it("falls back to Tự động and names the dropped pick when it no longer fits", () => {
    const picked = { model: "happy-wan" as const, auto: false };
    expect(choiceAfterBudget(undefined, picked, 2, 20, TABLE)).toEqual({
      choice: null,
      droppedPick: "happy-wan",
    });
  });

  it("takes an explicit model or Tự động as given", () => {
    const picked = { model: "happy-wan" as const, auto: false };
    expect(choiceAfterBudget(null, picked, 10, 20, TABLE).choice).toBeNull();
    expect(choiceAfterBudget("gemini-omni-flash", undefined, 10, 20, TABLE).choice).toBe(
      "gemini-omni-flash",
    );
  });
});

describe("the speaking model under a budget", () => {
  it("is the budget's model, whatever else was picked by hand", () => {
    const series = {
      models: { image: "gpt-image" as const },
      budget: { usd: 2, model: "gemini-omni-flash" as BudgetModelId },
    };
    expect(seriesPickedModels(series)).toEqual({
      image: "gpt-image",
      speech: "gemini-omni-flash",
      motion: "gemini-omni-flash",
    });
  });

  it("moves an old hand pick into the budget instead of letting it override the budget", () => {
    const budget = { usd: 2.5, model: "gemini-omni-flash" as BudgetModelId, auto: true };
    expect(speechChosenInBudget(budget, { speech: "happy-wan", image: "gpt-image" })).toEqual({
      budget: { ...budget, model: "happy-wan", auto: false },
      picked: { image: "gpt-image" },
    });
    expect(speechChosenInBudget(budget, { speech: "wan-3" })).toEqual({
      budget,
      picked: undefined,
    });
  });

  it("falls back to Tự động when the model picked no longer fits", () => {
    expect(choiceThatFits("happy-wan", 4, 15, TABLE)).toBe("happy-wan");
    expect(choiceThatFits("happy-wan", 4, 20, TABLE)).toBeNull();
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
    expect(lengthForBudget(2, 45, TABLE)).toBe(20);
    expect(lengthForBudget(10, 210, TABLE)).toBe(120);
    expect(lengthForBudget(15, 30, TABLE)).toBe(30);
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
