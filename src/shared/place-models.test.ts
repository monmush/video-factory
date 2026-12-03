import { describe, expect, it } from "vitest";
import { flux2ProBilledUnits } from "./cost/rates";
import { PLACE_MODELS, placePictureUsd, placeRequest, sentSize } from "./place-models";

const REFERENCE = { width: 3024, height: 4032 };

describe("placePictureUsd", () => {
  it.each([
    ["gpt-image", 0.05, 0.06],
    ["nano-banana-pro", 0.15, 0.15],
    ["nano-banana-2-1", 0.059, 0.061],
    ["seedream-5-5", 0.03, 0.042],
    ["flux-2-pro", 0.045, 0.075],
    ["flux-3", 0.07, 0.07],
  ] as const)("prices %s at its list price from text and with a reference", (id, text, withRef) => {
    expect(placePictureUsd(id, "9:16")).toBeCloseTo(text, 6);
    expect(placePictureUsd(id, "9:16", REFERENCE)).toBeCloseTo(withRef, 6);
  });

  it("prices FLUX.2 Pro by the size the reference is sent at", () => {
    expect(placePictureUsd("flux-2-pro", "9:16", { width: 4000, height: 4000 })).toBeCloseTo(
      0.09,
      6,
    );
    expect(placePictureUsd("flux-2-pro", "9:16", { width: 800, height: 600 })).toBeCloseTo(0.06, 6);
  });
});

describe("flux2ProBilledUnits", () => {
  it("bills the first output megapixel once and every further megapixel at half, rounding each image up", () => {
    expect(flux2ProBilledUnits({ width: 1024, height: 1024 }, [])).toBe(1);
    expect(flux2ProBilledUnits({ width: 1088, height: 1920 }, [])).toBe(1.5);
    expect(
      flux2ProBilledUnits({ width: 1088, height: 1920 }, [
        { width: 1025, height: 1024 },
        { width: 100, height: 100 },
      ]),
    ).toBe(3);
  });
});

describe("sentSize", () => {
  it("shrinks the long side to the upload limit and keeps small pictures as they are", () => {
    expect(sentSize({ width: 3024, height: 4032 })).toEqual({ width: 1152, height: 1536 });
    expect(sentSize({ width: 4000, height: 2000 })).toEqual({ width: 1536, height: 768 });
    expect(sentSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
  });
});

describe("placeRequest", () => {
  it.each(PLACE_MODELS.map((m) => [m.id, m] as const))(
    "%s uses its text endpoint without a reference and its edit endpoint with one",
    (id, model) => {
      const fromText = placeRequest(id, "9:16", "a place");
      expect(fromText.endpoint).toBe(model.textEndpoint);
      expect(fromText.input).toMatchObject({ prompt: "a place", output_format: "png" });
      expect(fromText.input).not.toHaveProperty("image_urls");

      const fromReference = placeRequest(id, "9:16", "a place", "https://x/ref.png");
      expect(fromReference.endpoint).toBe(model.referenceEndpoint);
      expect(fromReference.input).toMatchObject({
        ...fromText.input,
        image_urls: ["https://x/ref.png"],
      });
    },
  );

  it("asks every model for one vertical picture", () => {
    for (const model of PLACE_MODELS) {
      const { input } = placeRequest(model.id, "9:16", "a place");
      if ("num_images" in input) expect(input.num_images).toBe(1);
      const size = input.image_size as { width: number; height: number } | string | undefined;
      const vertical =
        input.aspect_ratio === "9:16" ||
        size === "portrait_16_9" ||
        (typeof size === "object" && size.height > size.width);
      expect(vertical, model.id).toBe(true);
    }
  });
});
