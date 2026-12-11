import { describe, expect, it } from "vitest";
import type { Script } from "../ipc";
import { NOW, plannedJob } from "../job.fixture";
import { AUTO_MODELS } from "../models";
import { promisedSec, scriptSeconds } from "../pace";
import { onlyPlace } from "../series-place";
import { LINES } from "../shot-list.fixture";
import type { VideoJob } from "../video-job";
import {
  orderPrice,
  madeBefore as pastJobs,
  pricingOf,
  ROOM_ABOVE_ESTIMATE,
  typicalUsdPerSec,
  typicalUsdPerSecOf,
  unitUsdOf,
  usdPerSec,
} from "./before-staging";
import type { Charge } from "./charges";
import { NO_MEASURED_RATES } from "./clip-rates";
import { limitsFromBudget, priceBeforeStagingUsd } from "./director-limits";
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
  charges: [{ at: NOW, kind: "speech", step: "segment:a", usd, billed: true }],
});

describe("the price of an order before staging", () => {
  it("prices a staged script again by its seconds once the series place has changed", () => {
    const price = orderPrice({
      scripts: [script("a", stagedFor("a").productIds)],
      jobOf: () => stagedFor("a"),
      usdOfSeconds: (sec) => sec * usdPerSec(AUTO_MODELS, pastJobs([], [])),
      seriesTargetSec: TARGET_SEC,
      places: onlyPlace("garage"),
      rates: NO_MEASURED_RATES,
    });
    expect(price.exact).toBe(false);
    expect(price.lines).toEqual([
      {
        scriptId: "a",
        usd:
          scriptSeconds(script("a"), TARGET_SEC) * typicalUsdPerSec(AUTO_MODELS, NO_MEASURED_RATES),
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
      usdOfSeconds: (sec) => sec * usdPerSec(AUTO_MODELS, pastJobs([], [])),
      seriesTargetSec: TARGET_SEC,
      places: onlyPlace(PLACE),
      rates: NO_MEASURED_RATES,
    });
    expect(price.exact).toBe(true);
    expect(price.maxUsd).toBeCloseTo(
      [...jobs.values()].reduce((n, j) => n + (costToFinishUsd(j, NO_MEASURED_RATES) ?? 0), 0),
    );
  });

  it("puts room above the estimate when a script is not staged yet", () => {
    const staged = stagedFor("a");
    const price = orderPrice({
      scripts: [script("a", staged.productIds), script("b")],
      jobOf: (id) => (id === "a" ? staged : undefined),
      usdOfSeconds: (sec) => sec * usdPerSec(AUTO_MODELS, pastJobs([], [])),
      seriesTargetSec: TARGET_SEC,
      places: onlyPlace(PLACE),
      rates: NO_MEASURED_RATES,
    });
    const unstaged =
      scriptSeconds(script("b"), TARGET_SEC) * typicalUsdPerSec(AUTO_MODELS, NO_MEASURED_RATES);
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
      usdOfSeconds: (sec) => sec * usdPerSec(AUTO_MODELS, pastJobs([], [])),
      seriesTargetSec: TARGET_SEC,
      places: onlyPlace(PLACE),
      rates: NO_MEASURED_RATES,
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
      usdOfSeconds: (sec) => sec * usdPerSec(AUTO_MODELS, pastJobs([same, other], [])),
      seriesTargetSec: TARGET_SEC,
      places: onlyPlace(PLACE),
      rates: NO_MEASURED_RATES,
    });
    const learned = usdPerSec(AUTO_MODELS, pastJobs([same], []));
    expect(learned).toBeCloseTo(30 / (promisedSec(same) as number));
    expect(price.estimateUsd).toBeCloseTo(scriptSeconds(script("b"), TARGET_SEC) * learned);
  });
});

const OMNI_THEN: typeof AUTO_MODELS = {
  ...AUTO_MODELS,
  speech: "gemini-omni-flash",
  motion: "wan-3",
};
const OMNI_NOW: typeof AUTO_MODELS = {
  ...OMNI_THEN,
  motion: "gemini-omni-flash",
};
const WAN: typeof AUTO_MODELS = { ...AUTO_MODELS, speech: "wan-3", motion: "wan-3" };

const charge = (kind: Charge["kind"], step: string, usd: number): Charge => ({
  at: NOW,
  kind,
  step,
  usd,
  billed: true,
});

interface PaidPerSec {
  speech: number;
  picture: number;
  motion: number;
  sound: number;
}

function finished(
  perSec: PaidPerSec,
  models: typeof AUTO_MODELS,
  seriesId: string,
  status: VideoJob["status"] = "done",
): VideoJob {
  const job: VideoJob = { ...plannedJob(models), seriesId, status, pace: 4 };
  const sec = promisedSec(job) as number;
  return {
    ...job,
    charges: [
      charge("speech", "segment:a", perSec.speech * sec),
      charge("still", "frame:b", perSec.picture * sec),
      charge("motion", "shot:1", perSec.motion * sec),
      charge("sound", "sound:c", perSec.sound * sec),
      charge("speech", "segment:a", 9),
    ],
  };
}

const OMNI_PAID: PaidPerSec = { speech: 0.045, picture: 0.012, motion: 0.008, sound: 0.003 };

const within = (estimate: number, paid: number) => Math.abs(estimate / paid - 1);

describe("the price per second before staging, against videos really paid for", () => {
  it("prices a 20 second Wan 3.0 video close to what one cost", () => {
    const promised = 19.8;
    const paidFirstPass = 4.62;
    expect(within(promised * typicalUsdPerSec(WAN, NO_MEASURED_RATES), paidFirstPass)).toBeLessThan(
      0.2,
    );
  });

  it("learns the parts made by the same models when the motion model has changed since", () => {
    const made = finished(OMNI_PAID, OMNI_THEN, "other-series");
    const perSec = usdPerSec(OMNI_NOW, pastJobs([], [made]));
    expect(perSec).toBeCloseTo(
      OMNI_PAID.speech +
        OMNI_PAID.picture +
        OMNI_PAID.sound +
        typicalUsdPerSecOf("motion", OMNI_NOW, NO_MEASURED_RATES),
    );
    expect(perSec).toBeLessThan(typicalUsdPerSec(OMNI_NOW, NO_MEASURED_RATES));
  });

  it("counts only the first charge of each step", () => {
    const made = finished(OMNI_PAID, OMNI_THEN, "s");
    const total = OMNI_PAID.speech + OMNI_PAID.picture + OMNI_PAID.motion + OMNI_PAID.sound;
    expect(usdPerSec(OMNI_THEN, pastJobs([made], []))).toBeCloseTo(total);
  });

  it("is not pulled by one odd video", () => {
    const usual = (speech: number) => finished({ ...OMNI_PAID, speech }, OMNI_THEN, "s");
    const jobs = [usual(0.04), usual(0.05), usual(0.9)];
    const perSec = usdPerSec(OMNI_THEN, pastJobs(jobs, []));
    const others = OMNI_PAID.picture + OMNI_PAID.motion + OMNI_PAID.sound;
    expect(perSec).toBeCloseTo(0.05 + others);
  });

  it("leaves out videos that failed, were stopped or have no length", () => {
    const failed = finished({ ...OMNI_PAID, speech: 5 }, OMNI_THEN, "s", "failed");
    const stopped = finished({ ...OMNI_PAID, speech: 5 }, OMNI_THEN, "s", "stopped");
    const noLength: VideoJob = { ...finished(OMNI_PAID, OMNI_THEN, "s"), lines: [] };
    const perSec = usdPerSec(OMNI_THEN, pastJobs([failed, stopped, noLength], []));
    expect(perSec).toBeCloseTo(typicalUsdPerSec(OMNI_THEN, NO_MEASURED_RATES));
  });

  it("learns from a finished video elsewhere when the series' only video on the model failed", () => {
    const failedHere = finished({ ...OMNI_PAID, speech: 5 }, OMNI_THEN, "this", "failed");
    const doneElsewhere = finished(OMNI_PAID, OMNI_THEN, "other");
    const perSec = usdPerSec(OMNI_THEN, pastJobs([failedHere], [failedHere, doneElsewhere]));
    const total = OMNI_PAID.speech + OMNI_PAID.picture + OMNI_PAID.motion + OMNI_PAID.sound;
    expect(perSec).toBeCloseTo(total);
  });

  it("prefers the series' own videos over the rest of the data folder", () => {
    const own = finished({ ...OMNI_PAID, speech: 0.02 }, OMNI_THEN, "this");
    const elsewhere = finished({ ...OMNI_PAID, speech: 0.3 }, OMNI_THEN, "other");
    const perSec = usdPerSec(OMNI_THEN, pastJobs([own], [own, elsewhere]));
    expect(perSec).toBeCloseTo(0.02 + OMNI_PAID.picture + OMNI_PAID.motion + OMNI_PAID.sound);
  });

  it("learns how much of the series moves from its videos made with another motion model", () => {
    const talkingOnly = finished({ ...OMNI_PAID, motion: 0 }, OMNI_THEN, "this");
    const perSec = usdPerSec(OMNI_NOW, pastJobs([talkingOnly], [talkingOnly]));
    expect(perSec).toBeCloseTo(OMNI_PAID.speech + OMNI_PAID.picture + OMNI_PAID.sound);
  });

  it("prices the moving clips of another motion model at that model's price", () => {
    const moving = finished(OMNI_PAID, OMNI_THEN, "this");
    const { perSec } = pricingOf(OMNI_NOW, pastJobs([moving], []));
    const ratio =
      unitUsdOf("motion", OMNI_NOW, NO_MEASURED_RATES) /
      unitUsdOf("motion", OMNI_THEN, NO_MEASURED_RATES);
    expect(perSec.motion).toBeCloseTo(OMNI_PAID.motion * ratio);
  });
});

describe("the price before staging under a budget", () => {
  const busy = finished({ ...OMNI_PAID, motion: 0.2, picture: 0.1 }, OMNI_NOW, "this");
  const pricing = pricingOf(OMNI_NOW, pastJobs([busy], []));

  const fixedUsd = (seconds: number) =>
    seconds * (pricing.perSec.speech + pricing.perSec.sound + pricing.perSec.reading);

  it("assumes fewer pictures and moving seconds so a budget it can hold is kept", () => {
    const seconds = 20;
    const typical = pricingOf(OMNI_NOW, pastJobs([], []));
    const full = priceBeforeStagingUsd(typical, seconds);
    for (const budgetUsd of [0.85 * full, 0.9 * full]) {
      const limited = priceBeforeStagingUsd(typical, seconds, budgetUsd);
      expect(limited).toBeLessThanOrEqual(budgetUsd);
      expect(limited).toBeLessThan(full);
    }
  });

  it("never assumes fewer than half the pictures and moving seconds of the video without a budget", () => {
    for (const seconds of [30, 90, 210]) {
      const full = priceBeforeStagingUsd(pricing, seconds) - fixedUsd(seconds);
      const tight = priceBeforeStagingUsd(pricing, seconds, 0.01) - fixedUsd(seconds);
      expect(tight).toBeCloseTo(full / 2);
    }
  });

  it("gives the director at least half the pictures and moving seconds of a video without a budget", () => {
    const seconds = 210;
    const free = limitsFromBudget(OMNI_NOW, seconds, 1000, NO_MEASURED_RATES);
    const tight = limitsFromBudget(OMNI_NOW, seconds, 1.5, NO_MEASURED_RATES, false);
    expect(tight.pictures * 2).toBeGreaterThanOrEqual(free.pictures);
    expect(tight.movingSec).toBeGreaterThan(0);
  });
});

describe("the price of a format whose speaker is never seen", () => {
  const talking = finished(OMNI_PAID, OMNI_NOW, "talking");
  const narrated = (readingPerSec: number): VideoJob => {
    const job: VideoJob = {
      ...finished({ ...OMNI_PAID, speech: 0 }, OMNI_NOW, "story"),
      speechReadOnly: true,
    };
    const sec = promisedSec(job) as number;
    return {
      ...job,
      charges: [...(job.charges ?? []), charge("voice", "segment:r", readingPerSec * sec)],
    };
  };

  it("has no talking clips, whatever the talking-video model", () => {
    const { perSec } = pricingOf(OMNI_NOW, pastJobs([], [talking]), false);
    expect(perSec.speech).toBe(0);
    expect(perSec.reading).toBeGreaterThan(0);
  });

  it("learns only from videos made the same way", () => {
    const story = narrated(0.004);
    const { perSec } = pricingOf(OMNI_NOW, pastJobs([], [talking, story]), false);
    expect(perSec.reading).toBeCloseTo(0.004);
    expect(perSec.image).toBeCloseTo(OMNI_PAID.picture);
    const spoken = pricingOf(OMNI_NOW, pastJobs([], [talking, story])).perSec;
    expect(spoken.speech).toBeCloseTo(OMNI_PAID.speech);
    expect(spoken.reading).toBe(0);
  });

  it("keeps a replaced voice with the talking clip it belongs to", () => {
    const swapped: VideoJob = {
      ...talking,
      charges: [
        ...(talking.charges ?? []),
        charge("voice", "swap:a", 0.01 * (promisedSec(talking) as number)),
      ],
    };
    const { perSec } = pricingOf(OMNI_NOW, pastJobs([swapped], []));
    expect(perSec.speech).toBeCloseTo(OMNI_PAID.speech + 0.01);
    expect(perSec.reading).toBe(0);
  });
});

describe("the price before staging under a budget, without talking clips", () => {
  it("leaves room for the voice-over so a cheaper moving-clip model never lands over the budget", () => {
    for (const motion of ["happy-wan", "heygen-video", "veo-3-1-lite"] as const) {
      const pricing = pricingOf({ ...AUTO_MODELS, motion }, pastJobs([], []), false);
      expect(priceBeforeStagingUsd(pricing, 30, 2)).toBeLessThanOrEqual(2);
    }
  });
});
