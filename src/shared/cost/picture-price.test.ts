import { describe, expect, it } from "vitest";
import { picturePrice, TYPICAL_REFERENCES } from "../image-models";
import { plannedJob } from "../job.fixture";
import { AUTO_MODELS, unitPrice } from "../models";
import type { JobFrame, VideoJob } from "../video-job";
import { NO_MEASURED_RATES } from "./clip-rates";
import {
  costToFinishUsd,
  frameReferences,
  frameUsd,
  stepEstimates,
  withFirstPass,
} from "./estimate";
import { STILL_PRICE } from "./rates";
import { costPanel } from "./table";

const placeholders = (n: number) => Array.from({ length: n }, (_, i) => `place-${i + 1}`);

function withReferences(job: VideoJob, frame: JobFrame, count: number): VideoJob {
  const live = job.live;
  if (!live) throw new Error("the job has no plan");
  const keyframes = live.plan.keyframes.map((k) =>
    k.id === frame.keyframe ? { ...k, references: placeholders(count) } : k,
  );
  return { ...job, live: { ...live, plan: { ...live.plan, keyframes } } };
}

const drawnFrame = (job: VideoJob) => {
  const frame = job.frames.find((f) => f.keyframe && f.kind !== "product");
  if (!frame) throw new Error("no frame drawn from a keyframe");
  return frame;
};

describe("a scene picture's price", () => {
  it("follows the number of reference pictures its request sends", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "gpt-image" });
    const frame = drawnFrame(job);
    const three = withReferences(job, frame, 3);
    const seven = withReferences(job, frame, 7);
    const more = 4 * STILL_PRICE.usdPerReference;
    expect(frameUsd(seven, frame) - frameUsd(three, frame)).toBeCloseTo(more, 9);
    expect(
      (costToFinishUsd(seven, NO_MEASURED_RATES) ?? 0) -
        (costToFinishUsd(three, NO_MEASURED_RATES) ?? 0),
    ).toBeCloseTo(more, 9);
    const row = stepEstimates(seven, NO_MEASURED_RATES).find((s) => s.key === `frame:${frame.id}`);
    expect(row?.quantity).toBe("1 ảnh, 7 ảnh tham chiếu");
    expect(row?.picture).toMatchObject({ references: 7, referencesKnown: true });
  });

  it("never counts more references than the model takes", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "gpt-image" });
    const frame = drawnFrame(job);
    const crowded = withReferences(job, frame, 12);
    expect(frameReferences(crowded, frame)).toBe(8);
    expect(frameUsd(crowded, frame)).toBeCloseTo(frameUsd(withReferences(job, frame, 8), frame));
  });

  it("is the typical price when the references cannot be known from the job", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "gpt-image" });
    const fallback = { ...drawnFrame(job), fallback: true };
    expect(frameReferences(job, fallback)).toBeNull();
    expect(frameUsd(job, fallback)).toBeCloseTo(
      unitPrice("image", "gpt-image", NO_MEASURED_RATES).usd,
    );
    expect(picturePrice("gpt-image", TYPICAL_REFERENCES).usd).toBeCloseTo(
      unitPrice("image", "gpt-image", NO_MEASURED_RATES).usd,
    );
  });

  it("stays flat for a model billed the same whatever it is given", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "nano-banana-3" });
    const frame = drawnFrame(job);
    expect(frameUsd(withReferences(job, frame, 7), frame)).toBe(
      frameUsd(withReferences(job, frame, 3), frame),
    );
    expect(picturePrice("nano-banana-3", 8).usd).toBe(picturePrice("nano-banana-3", 1).usd);
    const row = stepEstimates(job, NO_MEASURED_RATES).find((s) => s.key === `frame:${frame.id}`);
    expect(row?.picture).toBeUndefined();
  });
});

describe("the hover of a frozen first estimate", () => {
  const NOW = "2026-12-11T10:00:00.000Z";
  const pictureRow = (job: VideoJob, frame: JobFrame) =>
    costPanel(job, NO_MEASURED_RATES)?.steps.find((s) => s.key === `frame:${frame.id}`);

  it("shows the sum frozen with the number, not the video as it is now", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "gpt-image" });
    const frame = drawnFrame(job);
    const started = withFirstPass(withReferences(job, frame, 3), NOW, NO_MEASURED_RATES);
    const changed = { ...withReferences(started, frame, 7), firstPass: started.firstPass };
    const row = pictureRow(changed, frame);
    expect(row?.estimateUsd).toBeCloseTo(frameUsd(started, frame), 9);
    expect(row?.picture?.references).toBe(3);
    expect(row?.picture?.usd).toBeCloseTo(row?.estimateUsd ?? 0, 9);
  });

  it("shows no sum for an estimate frozen before the sum was kept", () => {
    const job = plannedJob({ ...AUTO_MODELS, image: "gpt-image" });
    const frame = drawnFrame(job);
    const started = withFirstPass(job, NOW, NO_MEASURED_RATES);
    const { pictures: _, ...frozenBefore } = started.firstPass ?? ({} as never);
    const old = { ...started, firstPass: frozenBefore };
    expect(pictureRow(started, frame)?.picture).toBeDefined();
    expect(pictureRow(old, frame)?.picture).toBeUndefined();
    expect(costPanel(old, NO_MEASURED_RATES)?.groups.some((g) => g.picture)).toBe(false);
  });
});
