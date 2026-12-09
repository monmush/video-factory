import { describe, expect, it } from "vitest";
import type { Script } from "../ipc";
import { NOW, plannedJob } from "../job.fixture";
import { AUTO_MODELS } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { LINES } from "../shot-list.fixture";
import type { VideoJob } from "../video-job";
import { orderPrice, ROOM_ABOVE_ESTIMATE, typicalUsdPerSec } from "./before-staging";
import { costToFinishUsd } from "./estimate";

const TARGET_SEC = 45;

const script = (id: string, productIds: string[] = []): Script => ({
  id,
  title: id,
  hook: "",
  lines: LINES,
  productIds,
  staging: "",
  status: "ready",
  brief: { kind: "topic" },
  mark: null,
  pinned: false,
  deletedAt: null,
  createdAt: "",
  updatedAt: "",
});

const stagedFor = (scriptId: string): VideoJob => ({ ...plannedJob(), scriptId });

const madeBefore = (usd: number, models = AUTO_MODELS): VideoJob => ({
  ...plannedJob(models),
  scriptId: "old",
  status: "done",
  pace: 4,
  firstPass: { at: NOW, usd, unknownSteps: 0, groups: {}, steps: {} },
});

describe("the price of an order before staging", () => {
  it("is exact when every chosen script is already staged", () => {
    const jobs = new Map([
      ["a", stagedFor("a")],
      ["b", stagedFor("b")],
    ]);
    const price = orderPrice({
      scripts: ["a", "b"].map((id) => script(id, jobs.get(id)?.productIds)),
      jobOf: (id) => jobs.get(id),
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      seriesJobs: [],
    });
    expect(price.exact).toBe(true);
    expect(price.maxUsd).toBeCloseTo(
      [...jobs.values()].reduce((n, j) => n + (costToFinishUsd(j) ?? 0), 0),
    );
  });

  it("puts room above the estimate when a script is not staged yet", () => {
    const staged = stagedFor("a");
    const price = orderPrice({
      scripts: [script("a", staged.productIds), script("b")],
      jobOf: (id) => (id === "a" ? staged : undefined),
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      seriesJobs: [],
    });
    const unstaged = scriptSeconds(script("b"), TARGET_SEC) * typicalUsdPerSec(AUTO_MODELS);
    expect(price.exact).toBe(false);
    expect(price.lines[1]?.usd).toBeCloseTo(unstaged);
    expect(price.maxUsd).toBeCloseTo(price.estimateUsd * (1 + ROOM_ABOVE_ESTIMATE));
  });

  it("prices an unstaged script from the series' videos on the same models", () => {
    const same = madeBefore(30);
    const other = madeBefore(500, { ...AUTO_MODELS, speech: "minimax-h3-max" });
    const price = orderPrice({
      scripts: [script("b")],
      jobOf: () => undefined,
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      seriesJobs: [same, other],
    });
    const perSec = 30 / (promisedSec(same) as number);
    expect(price.estimateUsd).toBeCloseTo(scriptSeconds(script("b"), TARGET_SEC) * perSec);
  });
});
