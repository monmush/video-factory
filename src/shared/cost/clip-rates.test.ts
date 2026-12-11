import { describe, expect, it } from "vitest";
import { plannedJob, WAN_3_MODELS } from "../job.fixture";
import { segmentAskedSec, segmentEstimateUsd, shotAskedSec } from "../model-requests";
import { unitPrice, unitPriceRule } from "../models";
import type { JobSegment } from "../speech";
import type { VideoJob } from "../video-job";
import { motionSide, speechSide, videoModel } from "../video-models";
import { clipBills, clipRatesOf } from "./clip-bills";
import { type ClipBill, measuredClipRates, NO_MEASURED_RATES } from "./clip-rates";
import { costToFinishUsd, shotEstimateUsd } from "./estimate";

const WAN = videoModel("wan-3");
const SPEAKING = speechSide(WAN).endpoint;
const MOVING = motionSide(WAN).endpoint;

const bill = (usdPerSec: number, day: number, endpoint = SPEAKING): ClipBill => ({
  endpoint,
  usd: usdPerSec * 4,
  seconds: 4,
  at: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`,
});

const billedSegment = (
  segment: JobSegment,
  usd: number,
  seconds: number,
  at: string,
  billed = true,
): JobSegment => ({
  ...segment,
  state: "done",
  model: "wan-3",
  seconds,
  submittedAt: at,
  costUsd: usd,
  costBilled: billed,
});

function withSegments(job: VideoJob, change: (s: JobSegment, i: number) => JobSegment): VideoJob {
  return { ...job, segments: job.segments?.map(change) };
}

describe("measured clip prices", () => {
  it("are the median of each endpoint's five most recent billed clips", () => {
    const bills = [
      bill(0.9, 1),
      bill(0.05, 9),
      bill(0.05, 10),
      bill(0.1, 11),
      bill(0.1, 12),
      bill(0.1, 13),
      bill(0.02, 10, MOVING),
    ];
    const rates = measuredClipRates(bills);
    expect(rates[SPEAKING]).toBeCloseTo(0.1);
    expect(rates[MOVING]).toBeCloseTo(0.02);
    expect(measuredClipRates([bill(0.05, 1), bill(0.07, 2)])[SPEAKING]).toBeCloseTo(0.06);
  });

  it("learn only from clips that were really billed, per second asked for", () => {
    const at = "2026-12-10T10:00:00.000Z";
    const job = withSegments(plannedJob(), (s, i) =>
      i === 0 ? billedSegment(s, 0.4, 8, at) : billedSegment(s, 5, 8, at, false),
    );
    expect(clipBills(job)).toEqual([{ endpoint: SPEAKING, usd: 0.4, seconds: 8, at }]);
    expect(clipRatesOf([job])[SPEAKING]).toBeCloseTo(0.05);
  });

  it("keep the voice replacement's charge out of the video model's price", () => {
    const at = "2026-12-10T10:00:00.000Z";
    const job = withSegments(plannedJob(), (s, i) =>
      i === 0
        ? {
            ...billedSegment(s, 0.4, 8, at),
            swap: {
              state: "done",
              costUsd: 0.08,
              costBilled: true,
              own: { clipSec: 8 },
            } as JobSegment["swap"],
          }
        : s,
    );
    expect(clipRatesOf([job])[SPEAKING]).toBeCloseTo(0.05);
  });

  it("fall back to the listed price for an endpoint with no bill yet", () => {
    const rates = measuredClipRates([bill(0.3, 1, MOVING)]);
    expect(unitPrice("speech", "wan-3", rates).usd).toBe(speechSide(WAN).usdPerSec);
    expect(unitPrice("motion", "wan-3", rates).usd).toBeCloseTo(0.3);
    expect(unitPriceRule("speech", "wan-3", rates)).toBe("Giá niêm yết, chưa có hóa đơn.");
    expect(unitPriceRule("motion", "wan-3", rates)).toBe("Theo hóa đơn gần đây.");
  });

  it("price a planned video's clips", () => {
    const job = plannedJob(WAN_3_MODELS);
    const rates = { [SPEAKING]: 0.5, [MOVING]: 0.25 };
    const segment = job.segments?.find((s) => segmentAskedSec(job, s)) as JobSegment;
    const shot = job.shots.find((s) => s.route === "motion");
    if (!shot) throw new Error("the plan has no moving shot");
    expect(segmentEstimateUsd(job, segment, rates)).toBeCloseTo(
      (segmentAskedSec(job, segment) ?? 0) * 0.5,
    );
    expect(shotEstimateUsd(job, shot, rates)).toBeCloseTo((shotAskedSec(job, shot) ?? 0) * 0.25);
    expect(costToFinishUsd(job, rates)).not.toBeCloseTo(
      costToFinishUsd(job, NO_MEASURED_RATES) ?? 0,
    );
  });
});
