import { describe, expect, it } from "vitest";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { STILL_PRICE } from "./cost/rates";
import { imageModel } from "./image-models";
import { fitDuration } from "./live-plan";
import { AUTO_MODELS, MODEL_KINDS } from "./models";
import { builtinRecipe } from "./recipe";
import { motionSec, type VideoModelId, videoModel } from "./video-models";

describe("builtinRecipe", () => {
  it("takes the stills from the series' picture model and the moving shots from its video model", () => {
    const wan = builtinRecipe(
      {
        image: "gpt-image",
        speech: "wan-3",
        motion: "wan-3",
        sound: "sound-effects-v3",
      },
      NO_MEASURED_RATES,
    );
    expect(wan.stills).toMatchObject({
      endpoint: "openai/gpt-image-2.6/sunburst/edit",
      input: { prompt: "{{prompt}}", image_urls: ["{{references}}"] },
      rate: {
        usd: STILL_PRICE.baseUsd,
        unit: "images",
        perReferenceUsd: STILL_PRICE.usdPerReference,
      },
    });
    expect(wan.motion).toMatchObject({
      endpoint: "alibaba/wan-3.0/image-to-video",
      input: { start_image_url: "{{keyframe}}", prompt: "{{prompt}}", audio: false },
    });

    const h3 = builtinRecipe(
      {
        image: "nano-banana-3",
        speech: "minimax-h3-max",
        motion: "minimax-h3-max",
        sound: "sound-effects-v3",
      },
      NO_MEASURED_RATES,
    );
    expect(h3.stills).toMatchObject({
      endpoint: "google/nano-banana-3/edit",
      input: { prompt: "{{prompt}}", image_urls: ["{{references}}"], aspect_ratio: "9:16" },
      rate: { usd: imageModel("nano-banana-3").fallbackUsd },
    });
    expect(h3.motion).toMatchObject({
      endpoint: "minimax/h3-max/image-to-video",
      input: { image_url: "{{keyframe}}", prompt_expansion_mode: "disabled" },
    });
  });

  it("describes every field it fills, with each video model's own length limits", () => {
    for (const image of MODEL_KINDS[0]?.models ?? []) {
      for (const motion of MODEL_KINDS[2]?.models ?? []) {
        const r = builtinRecipe(
          { ...AUTO_MODELS, image: image.id, motion: motion.id } as never,
          NO_MEASURED_RATES,
        );
        for (const role of [r.stills, r.motion]) {
          const names = role.schema.params.map((p) => p.name);
          expect(Object.keys(role.input).every((k) => names.includes(k))).toBe(true);
        }
        expect(r.stills.maxReferences).toBeGreaterThanOrEqual(5);
        expect(`${r.stills.name} ${r.motion.name}`).not.toMatch(/fal/i);
      }
    }
    const duration = (motion: VideoModelId) =>
      builtinRecipe({ ...AUTO_MODELS, motion }, NO_MEASURED_RATES).motion.schema.params.find(
        (p) => p.name === "duration",
      );
    expect(duration("wan-3")).toMatchObject({ min: 2, max: 30 });
    expect(duration("minimax-h3-max")).toMatchObject({ min: 1, max: 15 });
  });

  it("the plan asks a moving shot on the same length the model is asked and priced on", () => {
    for (const motion of ["kling-2-5-turbo", "veo-3-1-fast", "seedance-2-5", "wan-3"] as const) {
      const role = builtinRecipe({ ...AUTO_MODELS, motion }, NO_MEASURED_RATES).motion;
      for (const shotSec of [1.4, 4.5, 7.2]) {
        const fitted = fitDuration(role.schema, role.input, shotSec);
        expect(fitted.seconds).toBe(motionSec(videoModel(motion), shotSec));
        expect(fitted.input.duration).toEqual(
          videoModel(motion).encodeSec(fitted.seconds as number),
        );
      }
    }
  });
});
