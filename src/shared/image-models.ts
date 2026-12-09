import { NANO_BANANA_STILL_USD, STILL_USD } from "./cost/rates";
import type { AngleModel } from "./ipc";
import {
  currentPictureModelId,
  isReplacedPictureModelId,
  REPLACED_PICTURE_MODELS,
  type ReplacedPictureModelId,
} from "./picture-models";

export type ImageShape = "2:3" | "9:16";

export interface ImageModel {
  endpoint: string;
  name: string;
  fallbackUsd: number;
  maxReferences: number;
  input: (prompt: string, urls: string[], shape?: ImageShape) => Record<string, unknown>;
}

const nanoBananaInput =
  (resolution: string): ImageModel["input"] =>
  (prompt, image_urls, shape = "2:3") => ({
    prompt,
    image_urls,
    aspect_ratio: shape,
    resolution,
    num_images: 1,
    output_format: "png",
  });

export const MODELS: Record<AngleModel, ImageModel> = {
  "gpt-image": {
    endpoint: "openai/gpt-image-2.6/sunburst/edit",
    name: "GPT Image 2.6",
    fallbackUsd: STILL_USD,
    maxReferences: 8,
    input: (prompt, image_urls, shape = "2:3") => ({
      prompt,
      image_urls,
      image_size: shape === "9:16" ? "portrait_16_9" : { width: 1024, height: 1536 },
      background: "opaque",
      quality: "high",
      reasoning_effort: "medium",
      num_images: 1,
      output_format: "png",
    }),
  },
  "nano-banana-pro": {
    endpoint: "fal-ai/nano-banana-pro/edit",
    name: "Nano Banana Pro",
    fallbackUsd: NANO_BANANA_STILL_USD,
    maxReferences: 8,
    input: nanoBananaInput("1K"),
  },
};

const SEEDREAM_SIZE: Record<ImageShape, { width: number; height: number }> = {
  "9:16": { width: 1152, height: 2048 },
  "2:3": { width: 1024, height: 1536 },
};

export const VIDEO_IMAGE_MODELS = {
  ...MODELS,
  "nano-banana-3": {
    endpoint: "google/nano-banana-3/edit",
    name: "Nano Banana 3",
    fallbackUsd: 0.07,
    maxReferences: 8,
    input: nanoBananaInput("1K"),
  },
  "nano-banana-2-1": {
    endpoint: "google/nano-banana-2.1/edit",
    name: "Nano Banana 2.1",
    fallbackUsd: 0.06,
    maxReferences: 8,
    input: nanoBananaInput("1K"),
  },
  "seedream-5-5": {
    endpoint: "bytedance/seedream/v5.5/edit",
    name: "Seedream 5.5",
    fallbackUsd: 0.08,
    maxReferences: 8,
    input: (prompt, image_urls, shape = "2:3") => ({
      prompt,
      image_urls,
      image_size: SEEDREAM_SIZE[shape],
      num_images: 1,
      output_format: "png",
    }),
  },
  "flux-3-1": {
    endpoint: "blackforestlabs/flux-3.1/edit-image",
    name: "FLUX 3.1",
    fallbackUsd: 0.03,
    maxReferences: 8,
    input: (prompt, image_urls, shape = "2:3") => ({
      prompt,
      image_urls,
      aspect_ratio: shape,
      resolution: "1k",
      output_format: "png",
    }),
  },
} satisfies Record<string, ImageModel>;

export type ImageModelId = keyof typeof VIDEO_IMAGE_MODELS;

export const DEFAULT_IMAGE_MODEL: AngleModel = "gpt-image";

export const isImageModelId = (id: unknown): id is ImageModelId =>
  typeof id === "string" && Object.hasOwn(VIDEO_IMAGE_MODELS, id);

export const imageModelIdOf = (id: unknown): ImageModelId | undefined => {
  const current = currentPictureModelId(id);
  return isImageModelId(current) ? current : undefined;
};

export const imageModel = (id?: string | null): ImageModel =>
  VIDEO_IMAGE_MODELS[imageModelIdOf(id) ?? DEFAULT_IMAGE_MODEL];

const REPLACED_STILL_ENDPOINTS: Readonly<Record<ReplacedPictureModelId, string>> = {
  "flux-3": "blackforestlabs/flux-3/edit-image",
};

export const madeByStillEndpoint = (id?: string | null): string =>
  isReplacedPictureModelId(id) ? REPLACED_STILL_ENDPOINTS[id] : imageModel(id).endpoint;

export const madeByImageModelName = (id: string): string | undefined =>
  isReplacedPictureModelId(id) ? REPLACED_PICTURE_MODELS[id].name : undefined;
