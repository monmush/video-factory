import {
  flux2ProUsd,
  type MaiImageTier,
  maiImageUsd,
  PICTURE_USD,
  type PixelSize,
} from "./cost/rates";
import type { ModelGroup } from "./model-groups";

export const PICTURE_SHAPES = ["9:16", "1:1", "16:9"] as const;
export type PictureShape = (typeof PICTURE_SHAPES)[number];
export const DEFAULT_PICTURE_SHAPE: PictureShape = "9:16";

export const isPictureShape = (shape: unknown): shape is PictureShape =>
  PICTURE_SHAPES.includes(shape as PictureShape);

export const PICTURE_MODEL_IDS = [
  "gpt-image",
  "mai-image-2-7",
  "nano-banana-3",
  "seedream-5-5",
  "flux-3-1",
  "flux-2-pro",
  "mai-image-2-7-flash",
  "muse-image",
] as const;

export type PictureModelId = (typeof PICTURE_MODEL_IDS)[number];

export const DEFAULT_PICTURE_MODEL: PictureModelId = "gpt-image";

export const isPictureModelId = (id: unknown): id is PictureModelId =>
  PICTURE_MODEL_IDS.includes(id as PictureModelId);

export const REPLACED_PICTURE_MODELS = {
  "flux-3": { name: "FLUX 3", replacedBy: "flux-3-1" },
  "nano-banana-pro": { name: "Nano Banana Pro", replacedBy: "nano-banana-3" },
  "nano-banana-2-1": { name: "Nano Banana 2.1", replacedBy: "nano-banana-3" },
} as const satisfies Record<string, { name: string; replacedBy: PictureModelId }>;

export type ReplacedPictureModelId = keyof typeof REPLACED_PICTURE_MODELS;

export type MadeByPictureModelId = PictureModelId | ReplacedPictureModelId;

export const isReplacedPictureModelId = (id: unknown): id is ReplacedPictureModelId =>
  typeof id === "string" && Object.hasOwn(REPLACED_PICTURE_MODELS, id);

export const isMadeByPictureModelId = (id: unknown): id is MadeByPictureModelId =>
  isPictureModelId(id) || isReplacedPictureModelId(id);

export const currentPictureModelId = (id: unknown): unknown =>
  isReplacedPictureModelId(id) ? REPLACED_PICTURE_MODELS[id].replacedBy : id;

export const pictureModelIdOf = (id: unknown): PictureModelId | undefined => {
  const current = currentPictureModelId(id);
  return isPictureModelId(current) ? current : undefined;
};

export const REFERENCE_MAX_SIDE = 1536;

type ShapeInputs = Readonly<Record<PictureShape, Record<string, unknown>>>;

type Price = (shape: PictureShape, reference: PixelSize | undefined) => number;

interface PictureModel {
  id: PictureModelId;
  name: string;
  textEndpoint: string;
  referenceEndpoint: string;
  shapes: ShapeInputs;
  usd: Price;
  billedByTokens: boolean;
  group: ModelGroup;
  recommended?: true;
}

const flat =
  (prices: { text: number; reference: number }): Price =>
  (_shape, reference) =>
    reference ? prices.reference : prices.text;

const byShape = (inputs: (shape: PictureShape) => Record<string, unknown>): ShapeInputs =>
  Object.fromEntries(PICTURE_SHAPES.map((shape) => [shape, inputs(shape)])) as ShapeInputs;

export const GPT_IMAGE_OUTPUT: Readonly<Record<PictureShape, PixelSize>> = {
  "9:16": { width: 864, height: 1536 },
  "1:1": { width: 1152, height: 1152 },
  "16:9": { width: 1536, height: 864 },
};

export const FLUX_2_PRO_OUTPUT: Readonly<Record<PictureShape, PixelSize>> = {
  "9:16": { width: 1088, height: 1920 },
  "1:1": { width: 1440, height: 1440 },
  "16:9": { width: 1920, height: 1088 },
};

export const SEEDREAM_OUTPUT: Readonly<Record<PictureShape, PixelSize>> = {
  "9:16": { width: 1152, height: 2048 },
  "1:1": { width: 1536, height: 1536 },
  "16:9": { width: 2048, height: 1152 },
};

const MAI_IMAGE_SHAPES = byShape((shape) => ({
  image_size: FLUX_2_PRO_OUTPUT[shape],
  background: "opaque",
  output_format: "png",
}));

const maiImagePrice =
  (tier: MaiImageTier): Price =>
  (shape, reference) =>
    maiImageUsd(tier, FLUX_2_PRO_OUTPUT[shape], reference && sentSize(reference));

export const PICTURE_MODELS: readonly PictureModel[] = [
  {
    id: "gpt-image",
    name: "GPT Image 2.6",
    group: "standard",
    recommended: true,
    billedByTokens: true,
    textEndpoint: "openai/gpt-image-2.6/sunburst/text-to-image",
    referenceEndpoint: "openai/gpt-image-2.6/sunburst/edit",
    shapes: byShape((shape) => ({
      image_size: GPT_IMAGE_OUTPUT[shape],
      background: "opaque",
      quality: "high",
      reasoning_effort: "medium",
      num_images: 1,
      output_format: "png",
    })),
    usd: flat(PICTURE_USD.gptImage),
  },
  {
    id: "mai-image-2-7",
    name: "MAI-Image 2.7",
    group: "standard",
    billedByTokens: true,
    textEndpoint: "microsoft/mai-image-2.7/text-to-image",
    referenceEndpoint: "microsoft/mai-image-2.7/edit",
    shapes: MAI_IMAGE_SHAPES,
    usd: maiImagePrice("full"),
  },
  {
    id: "nano-banana-3",
    name: "Nano Banana 3",
    group: "standard",
    billedByTokens: true,
    textEndpoint: "google/nano-banana-3",
    referenceEndpoint: "google/nano-banana-3/edit",
    shapes: byShape((shape) => ({
      aspect_ratio: shape,
      resolution: "2K",
      num_images: 1,
      output_format: "png",
    })),
    usd: flat(PICTURE_USD.nanoBanana3),
  },
  {
    id: "seedream-5-5",
    name: "Seedream 5.5",
    group: "standard",
    billedByTokens: false,
    textEndpoint: "bytedance/seedream/v5.5/text-to-image",
    referenceEndpoint: "bytedance/seedream/v5.5/edit",
    shapes: byShape((shape) => ({
      image_size: SEEDREAM_OUTPUT[shape],
      num_images: 1,
      output_format: "png",
    })),
    usd: flat(PICTURE_USD.seedream),
  },
  {
    id: "flux-3-1",
    name: "FLUX 3.1",
    group: "standard",
    billedByTokens: false,
    textEndpoint: "blackforestlabs/flux-3.1/text-to-image",
    referenceEndpoint: "blackforestlabs/flux-3.1/edit-image",
    shapes: byShape((shape) => ({
      aspect_ratio: shape,
      resolution: "2k",
      output_format: "png",
    })),
    usd: flat(PICTURE_USD.flux31),
  },
  {
    id: "flux-2-pro",
    name: "FLUX.2 Pro",
    group: "standard",
    billedByTokens: false,
    textEndpoint: "fal-ai/flux-2-pro",
    referenceEndpoint: "fal-ai/flux-2-pro/edit",
    shapes: byShape((shape) => ({ image_size: FLUX_2_PRO_OUTPUT[shape], output_format: "png" })),
    usd: (shape, reference) =>
      flux2ProUsd(FLUX_2_PRO_OUTPUT[shape], reference ? [sentSize(reference)] : []),
  },
  {
    id: "mai-image-2-7-flash",
    name: "MAI-Image 2.7 Flash",
    group: "budget",
    recommended: true,
    billedByTokens: true,
    textEndpoint: "microsoft/mai-image-2.7/flash/text-to-image",
    referenceEndpoint: "microsoft/mai-image-2.7/flash/edit",
    shapes: MAI_IMAGE_SHAPES,
    usd: maiImagePrice("flash"),
  },
  {
    id: "muse-image",
    name: "Muse Image",
    group: "budget",
    billedByTokens: false,
    textEndpoint: "meta/muse-image/text-to-image",
    referenceEndpoint: "meta/muse-image/edit",
    shapes: byShape((shape) => ({
      aspect_ratio: shape,
      num_images: 1,
      output_format: "png",
    })),
    usd: flat(PICTURE_USD.muse),
  },
];

export const pictureModel = (id: PictureModelId): PictureModel =>
  PICTURE_MODELS.find((m) => m.id === id) as PictureModel;

export function sentSize(size: PixelSize, maxSide = REFERENCE_MAX_SIDE): PixelSize {
  const longest = Math.max(size.width, size.height);
  if (longest <= maxSide) return size;
  return size.width >= size.height
    ? { width: maxSide, height: Math.round((size.height * maxSide) / size.width) }
    : { width: Math.round((size.width * maxSide) / size.height), height: maxSide };
}

export const picturePriceUsd = (
  model: PictureModelId,
  shape: PictureShape,
  reference?: PixelSize,
): number => pictureModel(model).usd(shape, reference);

export interface PictureRequest {
  endpoint: string;
  input: Record<string, unknown>;
}

export function pictureRequest(
  model: PictureModelId,
  shape: PictureShape,
  prompt: string,
  referenceUrl?: string,
): PictureRequest {
  const config = pictureModel(model);
  const input = { prompt, ...config.shapes[shape] };
  return referenceUrl
    ? { endpoint: config.referenceEndpoint, input: { ...input, image_urls: [referenceUrl] } }
    : { endpoint: config.textEndpoint, input };
}
