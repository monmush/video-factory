import { describe, expect, it } from "vitest";
import { flux2ProBilledUnits, SEEDREAM_FLAT_PRICE_MAX_PIXELS } from "./cost/rates";
import {
  FLUX_2_PRO_OUTPUT,
  PICTURE_MODELS,
  PICTURE_SHAPES,
  picturePriceUsd,
  pictureRequest,
  SEEDREAM_OUTPUT,
  sentSize,
} from "./picture-models";

const REFERENCE = { width: 3024, height: 4032 };

describe("picturePriceUsd", () => {
  it.each([
    ["gpt-image", 0.035, 0.045],
    ["nano-banana-3", 0.07, 0.07],
    ["seedream-5-5", 0.03, 0.042],
    ["flux-2-pro", 0.045, 0.075],
    ["flux-3-1", 0.06, 0.06],
    ["muse-image", 0.01, 0.01],
  ] as const)(
    "prices %s at its list price in every ratio, from text and with a reference",
    (id, text, withRef) => {
      for (const shape of PICTURE_SHAPES) {
        expect(picturePriceUsd(id, shape), shape).toBeCloseTo(text, 6);
        expect(picturePriceUsd(id, shape, REFERENCE), shape).toBeCloseTo(withRef, 6);
      }
    },
  );

  it("prices FLUX.2 Pro by the size the reference is sent at", () => {
    expect(picturePriceUsd("flux-2-pro", "9:16", { width: 4000, height: 4000 })).toBeCloseTo(
      0.09,
      6,
    );
    expect(picturePriceUsd("flux-2-pro", "1:1", { width: 800, height: 600 })).toBeCloseTo(0.06, 6);
  });

  it("prices MAI-Image by the tokens of the picture made and of the reference as it is sent", () => {
    const tall = (1088 * 1920) / 1024;
    const sentReference = (1152 * 1536) / 1024;
    expect(picturePriceUsd("mai-image-2-7", "9:16")).toBeCloseTo((tall * 34) / 1e6, 9);
    expect(picturePriceUsd("mai-image-2-7", "9:16", REFERENCE)).toBeCloseTo(
      (tall * 34 + sentReference * 8) / 1e6,
      9,
    );
    expect(picturePriceUsd("mai-image-2-7-flash", "9:16", REFERENCE)).toBeCloseTo(
      (tall * 10 + sentReference * 2.5) / 1e6,
      9,
    );
  });

  it("keeps every Seedream size inside its flat price", () => {
    for (const shape of PICTURE_SHAPES) {
      const { width, height } = SEEDREAM_OUTPUT[shape];
      expect(width * height, shape).toBeLessThanOrEqual(SEEDREAM_FLAT_PRICE_MAX_PIXELS);
    }
  });

  it("keeps every FLUX.2 Pro size within the endpoint's limits", () => {
    for (const shape of PICTURE_SHAPES) {
      const { width, height } = FLUX_2_PRO_OUTPUT[shape];
      expect(width % 16 === 0 && height % 16 === 0, shape).toBe(true);
      expect(Math.max(width, height), shape).toBeLessThanOrEqual(2560);
    }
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

describe("pictureRequest", () => {
  it.each(PICTURE_MODELS.map((m) => [m.id, m] as const))(
    "%s uses its text endpoint without a reference and its edit endpoint with one",
    (id, model) => {
      const fromText = pictureRequest(id, "9:16", "a place");
      expect(fromText.endpoint).toBe(model.textEndpoint);
      expect(fromText.input).toMatchObject({ prompt: "a place", output_format: "png" });
      expect(fromText.input).not.toHaveProperty("image_urls");

      const fromReference = pictureRequest(id, "9:16", "a place", "https://x/ref.png");
      expect(fromReference.endpoint).toBe(model.referenceEndpoint);
      expect(fromReference.input).toMatchObject({
        ...fromText.input,
        image_urls: ["https://x/ref.png"],
      });
    },
  );

  const orientation = (input: Record<string, unknown>) => {
    const size = input.image_size as { width: number; height: number } | string | undefined;
    const ratio = input.aspect_ratio;
    if (ratio === "9:16" || size === "portrait_16_9") return "tall";
    if (ratio === "16:9" || size === "landscape_16_9") return "wide";
    if (ratio === "1:1" || size === "square_hd") return "square";
    if (typeof size !== "object") return "unknown";
    return size.height > size.width ? "tall" : size.width > size.height ? "wide" : "square";
  };

  it.each([
    ["9:16", "tall"],
    ["1:1", "square"],
    ["16:9", "wide"],
  ] as const)("asks every model for one %s picture on both endpoints", (shape, expected) => {
    for (const model of PICTURE_MODELS) {
      for (const reference of [undefined, "https://x/ref.png"]) {
        const { input } = pictureRequest(model.id, shape, "a place", reference);
        if ("num_images" in input) expect(input.num_images).toBe(1);
        expect(orientation(input), model.id).toBe(expected);
      }
    }
  });
});
