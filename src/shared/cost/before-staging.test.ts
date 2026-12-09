import { describe, expect, it } from "vitest";
import type { Script } from "../ipc";
import { NOW, plannedJob } from "../job.fixture";
import { AUTO_MODELS } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { LINES } from "../shot-list.fixture";
import type { VideoJob } from "../video-job";
import { orderPrice, ROOM_ABOVE_ESTIMATE, typicalUsdPerSec, usdPerSec } from "./before-staging";
import type { Charge } from "./charges";
import { costToFinishUsd, unknownPriceSteps } from "./estimate";

const TARGET_SEC = 45;
const PLACE = "room";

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
  it("prices a staged script again by its seconds once the series place has changed", () => {
    const price = orderPrice({
      scripts: [script("a", stagedFor("a").productIds)],
      jobOf: () => stagedFor("a"),
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      made: { seriesJobs: [], allJobs: [] },
      seriesPlaceId: "garage",
    });
    expect(price.exact).toBe(false);
    expect(price.lines).toEqual([
      {
        scriptId: "a",
        usd: scriptSeconds(script("a"), TARGET_SEC) * typicalUsdPerSec(AUTO_MODELS),
        staged: false,
      },
    ]);
  });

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
      made: { seriesJobs: [], allJobs: [] },
      seriesPlaceId: PLACE,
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
      made: { seriesJobs: [], allJobs: [] },
      seriesPlaceId: PLACE,
    });
    const unstaged = scriptSeconds(script("b"), TARGET_SEC) * typicalUsdPerSec(AUTO_MODELS);
    expect(price.exact).toBe(false);
    expect(price.lines[1]?.usd).toBeCloseTo(unstaged);
    expect(price.maxUsd).toBeCloseTo(price.estimateUsd * (1 + ROOM_ABOVE_ESTIMATE));
  });

  it("leaves out a staged script with a step of unknown price", () => {
    const staged = stagedFor("a");
    const unpriced: VideoJob = {
      ...staged,
      segments: staged.segments?.map((s, i) => (i === 0 ? { ...s, atLeastSec: 999 } : s)),
    };
    expect(unknownPriceSteps(unpriced)).toBeGreaterThan(0);
    const price = orderPrice({
      scripts: [script("a", unpriced.productIds), script("b")],
      jobOf: (id) => (id === "a" ? unpriced : undefined),
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      made: { seriesJobs: [], allJobs: [] },
      seriesPlaceId: PLACE,
    });
    expect(price.unpriced).toEqual(["a"]);
    expect(price.lines.map((l) => l.scriptId)).toEqual(["b"]);
  });

  it("prices an unstaged script from the series' videos on the same models", () => {
    const same = madeBefore(30);
    const other = madeBefore(500, { ...AUTO_MODELS, speech: "minimax-h3-max" });
    const price = orderPrice({
      scripts: [script("b")],
      jobOf: () => undefined,
      models: AUTO_MODELS,
      seriesTargetSec: TARGET_SEC,
      made: { seriesJobs: [same, other], allJobs: [] },
      seriesPlaceId: PLACE,
    });
    const perSec = 30 / (promisedSec(same) as number);
    expect(price.estimateUsd).toBeCloseTo(scriptSeconds(script("b"), TARGET_SEC) * perSec);
  });
});

const OMNI: typeof AUTO_MODELS = {
  ...AUTO_MODELS,
  speech: "gemini-omni-flash",
  motion: "wan-3",
};
const WAN: typeof AUTO_MODELS = { ...AUTO_MODELS, speech: "wan-3", motion: "wan-3" };

const charge = (step: string, usd: number): Charge => ({
  at: NOW,
  kind: "speech",
  step,
  usd,
  billed: true,
});

function finishedAt(usdPerPromisedSec: number, models: typeof AUTO_MODELS, seriesId: string) {
  const job: VideoJob = { ...plannedJob(models), seriesId, status: "done", pace: 4 };
  const paid = usdPerPromisedSec * (promisedSec(job) as number);
  return {
    ...job,
    firstPass: { at: NOW, usd: paid * 1.6, unknownSteps: 0, groups: {}, steps: {} },
    charges: [
      charge("segment:a", paid * 0.75),
      charge("frame:b", paid * 0.25),
      charge("segment:a", 9),
    ],
  };
}

const within = (estimate: number, paid: number) => Math.abs(estimate / paid - 1);

describe("the price per second before staging, against videos really paid for", () => {
  it("prices a 20 second Wan 3.0 video close to what one cost", () => {
    const promised = 19.8;
    const paidFirstPass = 4.62;
    expect(within(promised * typicalUsdPerSec(WAN), paidFirstPass)).toBeLessThan(0.2);
  });

  it("learns an Omni Flash price from a video of another series, from what it was billed the first time", () => {
    const elsewhere = finishedAt(1.31 / 19.4, OMNI, "other-series");
    const perSec = usdPerSec(OMNI, { seriesJobs: [], allJobs: [elsewhere] });
    expect(within(20.0 * perSec, 1.46)).toBeLessThan(0.2);
  });

  it("prefers the series' own videos over the rest of the data folder", () => {
    const own = finishedAt(0.1, OMNI, "this");
    const elsewhere = finishedAt(0.3, OMNI, "other");
    expect(usdPerSec(OMNI, { seriesJobs: [own], allJobs: [own, elsewhere] })).toBeCloseTo(0.1);
  });
});
