import { describe, expect, it } from "vitest";
import { plannedJob } from "../job.fixture";
import { segmentAskedSec, segmentEstimateUsd, shotAskedSec } from "../model-requests";
import { AUTO_MODELS, MODEL_KINDS, type ModelKind, unitPrice } from "../models";
import { isRead } from "../speech";
import { frameModelId, madeByProvider, type VideoJob } from "../video-job";
import { frameUsd, shotEstimateUsd } from "./estimate";
import { swapEstimateUsd, swapsTheVoice } from "./swap-cost";

const modelsOf = (kind: ModelKind) =>
  MODEL_KINDS.find((k) => k.kind === kind)?.models.map((m) => m.id) ?? [];

const jobWith = (kind: ModelKind, id: string): VideoJob =>
  plannedJob({ ...AUTO_MODELS, [kind]: id });

const sum = (values: readonly number[]) => values.reduce((n, v) => n + v, 0);

describe("the price a model menu lists", () => {
  it.each(modelsOf("motion"))("for moving scenes is what %s is estimated per second", (id) => {
    const job = jobWith("motion", id);
    const shots = job.shots.filter((s) => madeByProvider(s) && shotAskedSec(job, s));
    expect(shots.length).toBeGreaterThan(0);
    const usd = sum(shots.map((s) => shotEstimateUsd(job, s)));
    const sec = sum(shots.map((s) => shotAskedSec(job, s) ?? 0));
    expect(usd / sec).toBeCloseTo(unitPrice("motion", id).usd, 9);
  });

  it.each(modelsOf("speech"))(
    "for speaking scenes is what %s is estimated per second, voice replacement included",
    (id) => {
      const job = jobWith("speech", id);
      const spoken = (job.segments ?? []).filter((s) => !isRead(s));
      expect(spoken.length).toBeGreaterThan(0);
      const usd = sum(
        spoken.map(
          (s) =>
            (segmentEstimateUsd(job, s) ?? 0) +
            (swapsTheVoice(job, s) ? swapEstimateUsd(job, s) : 0),
        ),
      );
      const sec = sum(spoken.map((s) => segmentAskedSec(job, s) ?? 0));
      expect(usd / sec).toBeCloseTo(unitPrice("speech", id).usd, 9);
    },
  );

  it.each(modelsOf("image"))("for pictures is what %s is estimated per picture", (id) => {
    const job = jobWith("image", id);
    const frame = job.frames.find((f) => frameModelId(job, f) === id);
    expect(frame).toBeDefined();
    if (frame) expect(frameUsd(job, frame)).toBe(unitPrice("image", id).usd);
  });
});
