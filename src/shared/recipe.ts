import { type ClipRates, clipUsdPerSec } from "./cost/clip-rates";
import { imageModel } from "./image-models";
import type { ModelSchema, Rate } from "./live-plan";
import type { JobModels } from "./models";
import { allowedSecs, motionSide, shortestSec, type VideoModel, videoModel } from "./video-models";

export interface RoleModel {
  endpoint: string;
  name: string;
  input: Record<string, unknown>;
  rate: Rate;
  schema: ModelSchema;
  why?: string;
}

export interface Recipe {
  version: 1;
  id: string;
  source: "builtin";
  stills: RoleModel & { maxReferences: number };
  motion: RoleModel;
}

export const PROMPT_SLOT = "{{prompt}}";
export const REFERENCES_SLOT = "{{references}}";
const KEYFRAME_SLOT = "{{keyframe}}";

function paramsOf(
  input: Record<string, unknown>,
  required: readonly string[],
  limits: Record<string, Partial<ModelSchema["params"][number]>> = {},
): ModelSchema["params"] {
  return Object.entries(input).map(([name, value]) => ({
    name,
    type: Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value,
    required: required.includes(name),
    ...limits[name],
  }));
}

function stillsRole(models: JobModels): Recipe["stills"] {
  const model = imageModel(models.image);
  const input = model.input(PROMPT_SLOT, [REFERENCES_SLOT], "9:16");
  return {
    endpoint: model.endpoint,
    name: model.name,
    input,
    rate: model.perReference
      ? {
          usd: model.perReference.baseUsd,
          unit: "images",
          perReferenceUsd: model.perReference.usdPerReference,
        }
      : { usd: model.fallbackUsd, unit: "images" },
    schema: {
      endpoint: model.endpoint,
      name: model.name,
      category: "image-to-image",
      params: paramsOf(input, ["prompt", "image_urls"]),
      outputs: ["images"],
    },
    why: "The series' picture model.",
    maxReferences: model.maxReferences,
  };
}

function durationParam(model: VideoModel): Partial<ModelSchema["params"][number]> {
  const shortest = shortestSec(model);
  const encoded = model.encodeSec(shortest);
  if (typeof encoded === "number" && !("values" in model.lengths)) {
    return { min: model.lengths.min, max: model.lengths.max };
  }
  return {
    type: typeof encoded === "number" ? "integer" : "string",
    enum: allowedSecs(model).map(model.encodeSec),
  };
}

function motionRole(models: JobModels, rates: ClipRates): RoleModel {
  const model = videoModel(models.motion);
  const side = motionSide(model);
  const input = side.input({
    prompt: PROMPT_SLOT,
    imageUrl: KEYFRAME_SLOT,
    seconds: shortestSec(model),
  });
  return {
    endpoint: side.endpoint,
    name: model.name,
    input,
    rate: { usd: clipUsdPerSec(side, rates), unit: "seconds", minSeconds: shortestSec(model) },
    schema: {
      endpoint: side.endpoint,
      name: model.name,
      category: "image-to-video",
      params: paramsOf(input, [], { duration: durationParam(model) }),
      outputs: ["video"],
    },
    why: "The series' model for moving shots where nobody speaks.",
  };
}

export const builtinRecipe = (models: JobModels, rates: ClipRates): Recipe => ({
  version: 1,
  id: `builtin-${models.image}-${models.motion}`,
  source: "builtin",
  stills: stillsRole(models),
  motion: motionRole(models, rates),
});
