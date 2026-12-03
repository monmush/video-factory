import { flux2ProUsd, type PixelSize, PLACE_PICTURE_USD } from "./cost/rates";

export const PLACE_SHAPES = ["9:16"] as const;
export type PlaceShape = (typeof PLACE_SHAPES)[number];
export const DEFAULT_PLACE_SHAPE: PlaceShape = "9:16";

export const isPlaceShape = (shape: unknown): shape is PlaceShape =>
  PLACE_SHAPES.includes(shape as PlaceShape);

export const PLACE_MODEL_IDS = [
  "gpt-image",
  "nano-banana-pro",
  "nano-banana-2-1",
  "seedream-5-5",
  "flux-2-pro",
  "flux-3",
] as const;

export type PlaceModelId = (typeof PLACE_MODEL_IDS)[number];

export const DEFAULT_PLACE_MODEL: PlaceModelId = "gpt-image";

export const isPlaceModelId = (id: unknown): id is PlaceModelId =>
  PLACE_MODEL_IDS.includes(id as PlaceModelId);

export const REFERENCE_MAX_SIDE = 1536;

type ShapeInputs = Readonly<Record<PlaceShape, Record<string, unknown>>>;

type Price = (shape: PlaceShape, reference: PixelSize | undefined) => number;

interface PlaceModel {
  id: PlaceModelId;
  name: string;
  textEndpoint: string;
  referenceEndpoint: string;
  shapes: ShapeInputs;
  usd: Price;
}

const flat =
  (prices: { text: number; reference: number }): Price =>
  (_shape, reference) =>
    reference ? prices.reference : prices.text;

const FLUX_2_PRO_OUTPUT: Readonly<Record<PlaceShape, PixelSize>> = {
  "9:16": { width: 1088, height: 1920 },
};

const SEEDREAM_OUTPUT: Readonly<Record<PlaceShape, PixelSize>> = {
  "9:16": { width: 1152, height: 2048 },
};

export const PLACE_MODELS: readonly PlaceModel[] = [
  {
    id: "gpt-image",
    name: "GPT Image 2.6",
    textEndpoint: "openai/gpt-image-2.6/sunburst/text-to-image",
    referenceEndpoint: "openai/gpt-image-2.6/sunburst/edit",
    shapes: {
      "9:16": {
        image_size: "portrait_16_9",
        background: "opaque",
        quality: "high",
        reasoning_effort: "medium",
        num_images: 1,
        output_format: "png",
      },
    },
    usd: flat(PLACE_PICTURE_USD.gptImage),
  },
  {
    id: "nano-banana-pro",
    name: "Nano Banana Pro",
    textEndpoint: "fal-ai/nano-banana-pro",
    referenceEndpoint: "fal-ai/nano-banana-pro/edit",
    shapes: {
      "9:16": { aspect_ratio: "9:16", resolution: "2K", num_images: 1, output_format: "png" },
    },
    usd: flat(PLACE_PICTURE_USD.nanoBananaPro),
  },
  {
    id: "nano-banana-2-1",
    name: "Nano Banana 2.1",
    textEndpoint: "google/nano-banana-2.1",
    referenceEndpoint: "google/nano-banana-2.1/edit",
    shapes: {
      "9:16": { aspect_ratio: "9:16", resolution: "2K", num_images: 1, output_format: "png" },
    },
    usd: flat(PLACE_PICTURE_USD.nanoBanana21),
  },
  {
    id: "seedream-5-5",
    name: "Seedream 5.5",
    textEndpoint: "bytedance/seedream/v5.5/text-to-image",
    referenceEndpoint: "bytedance/seedream/v5.5/edit",
    shapes: {
      "9:16": { image_size: SEEDREAM_OUTPUT["9:16"], num_images: 1, output_format: "png" },
    },
    usd: flat(PLACE_PICTURE_USD.seedream),
  },
  {
    id: "flux-2-pro",
    name: "FLUX.2 Pro",
    textEndpoint: "fal-ai/flux-2-pro",
    referenceEndpoint: "fal-ai/flux-2-pro/edit",
    shapes: {
      "9:16": { image_size: FLUX_2_PRO_OUTPUT["9:16"], output_format: "png" },
    },
    usd: (shape, reference) =>
      flux2ProUsd(FLUX_2_PRO_OUTPUT[shape], reference ? [sentSize(reference)] : []),
  },
  {
    id: "flux-3",
    name: "FLUX 3",
    textEndpoint: "blackforestlabs/flux-3/text-to-image",
    referenceEndpoint: "blackforestlabs/flux-3/edit-image",
    shapes: {
      "9:16": { aspect_ratio: "9:16", resolution: "1.5k", output_format: "png" },
    },
    usd: flat(PLACE_PICTURE_USD.flux3),
  },
];

export const placeModel = (id: PlaceModelId): PlaceModel =>
  PLACE_MODELS.find((m) => m.id === id) as PlaceModel;

export function sentSize(size: PixelSize, maxSide = REFERENCE_MAX_SIDE): PixelSize {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxSide) return size;
  return size.width >= size.height
    ? { width: maxSide, height: Math.round((size.height * maxSide) / size.width) }
    : { width: Math.round((size.width * maxSide) / size.height), height: maxSide };
}

export const placePictureUsd = (
  model: PlaceModelId,
  shape: PlaceShape,
  reference?: PixelSize,
): number => placeModel(model).usd(shape, reference);

export interface PlaceRequest {
  endpoint: string;
  input: Record<string, unknown>;
}

export function placeRequest(
  model: PlaceModelId,
  shape: PlaceShape,
  prompt: string,
  referenceUrl?: string,
): PlaceRequest {
  const config = placeModel(model);
  const input = { prompt, ...config.shapes[shape] };
  return referenceUrl
    ? { endpoint: config.referenceEndpoint, input: { ...input, image_urls: [referenceUrl] } }
    : { endpoint: config.textEndpoint, input };
}
