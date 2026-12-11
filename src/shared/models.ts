import { type ClipRates, isMeasured } from "./cost/clip-rates";
import { formatSmallCost } from "./credits";
import {
  DEFAULT_IMAGE_MODEL,
  type ImageModel,
  type ImageModelId,
  imageModel,
  imageModelIdOf,
  isImageModelId,
  madeByImageModelName,
  type PerReferencePrice,
  picturePrice,
  VIDEO_IMAGE_MODELS,
} from "./image-models";
import type { Grouped } from "./model-groups";
import {
  AUTO_SOUND_MODEL,
  isSoundModelId,
  SOUND_MODELS,
  type SoundModelId,
  soundModel,
} from "./sound-models";
import {
  AUTO_VIDEO_MODEL,
  isRoleModelId,
  roleModels,
  sideOf,
  unitUsdPerSec,
  type VideoModelId,
  type VideoRole,
  videoModel,
} from "./video-models";

export type { ImageModelId } from "./image-models";

export interface JobModels {
  image: ImageModelId;
  speech: VideoModelId;
  motion: VideoModelId;
  sound: SoundModelId;
}

export type SeriesModels = Partial<JobModels>;

export type ModelKind = keyof JobModels;

export const MODEL_KIND_ORDER: readonly ModelKind[] = ["image", "speech", "motion", "sound"];

export const AUTO_MODELS: JobModels = {
  image: DEFAULT_IMAGE_MODEL,
  speech: AUTO_VIDEO_MODEL,
  motion: AUTO_VIDEO_MODEL,
  sound: AUTO_SOUND_MODEL,
};

export interface ModelChoice extends Grouped {
  id: string;
  name: string;
}

export const KIND_LABEL: Record<ModelKind, string> = {
  image: "Hình ảnh",
  speech: "Video nhân vật nói",
  motion: "Video cảnh quay",
  sound: "Hiệu ứng âm thanh",
};

const choiceOf = (id: string, model: Grouped & { name: string }): ModelChoice => ({
  id,
  name: model.name,
  ...(model.group ? { group: model.group } : {}),
  ...(model.recommended ? { recommended: true } : {}),
});

const videoChoices = (role: VideoRole): ModelChoice[] =>
  roleModels(role).map((m) => choiceOf(m.id, m));

const CHOICES: Record<ModelKind, ModelChoice[]> = {
  image: Object.entries(VIDEO_IMAGE_MODELS).map(([id, m]: [string, ImageModel]) => choiceOf(id, m)),
  speech: videoChoices("speech"),
  motion: videoChoices("motion"),
  sound: SOUND_MODELS.map((m) => ({ id: m.id, name: m.name })),
};

export const MODEL_KINDS: readonly { kind: ModelKind; label: string; models: ModelChoice[] }[] =
  MODEL_KIND_ORDER.map((kind) => ({ kind, label: KIND_LABEL[kind], models: CHOICES[kind] }));

export const isModel = (kind: ModelKind, id: unknown): boolean =>
  kind === "image"
    ? isImageModelId(id)
    : kind === "sound"
      ? isSoundModelId(id)
      : isRoleModelId(kind, id);

export const currentModelId = (kind: ModelKind, id: unknown): string | undefined => {
  const current = kind === "image" ? imageModelIdOf(id) : id;
  return isModel(kind, current) ? (current as string) : undefined;
};

export const isModelKind = (kind: unknown): kind is ModelKind =>
  typeof kind === "string" && (MODEL_KIND_ORDER as readonly string[]).includes(kind);

function picked(given: Record<string, unknown>): SeriesModels {
  const out: Record<string, unknown> = {};
  for (const kind of MODEL_KIND_ORDER) {
    const id = currentModelId(kind, given[kind]);
    if (id) out[kind] = id;
  }
  return out as SeriesModels;
}

export function withVideoSplit(raw: unknown): Record<string, unknown> {
  const { video, ...given } = (raw ?? {}) as Record<string, unknown>;
  if (video === undefined) return given;
  return { speech: video, motion: video, ...given };
}

export function seriesModels(raw: unknown): SeriesModels | undefined {
  const chosen = picked(withVideoSplit(raw));
  return Object.keys(chosen).length ? chosen : undefined;
}

export const resolvedModels = (chosen?: SeriesModels): JobModels => ({
  image: chosen?.image ?? AUTO_MODELS.image,
  speech: chosen?.speech ?? AUTO_MODELS.speech,
  motion: chosen?.motion ?? AUTO_MODELS.motion,
  sound: chosen?.sound ?? AUTO_MODELS.sound,
});

export const ownOrSeriesModels = (series?: SeriesModels, own?: SeriesModels): JobModels =>
  resolvedModels({ ...series, ...own });

export const sameModels = (a: JobModels | undefined, b: JobModels) =>
  MODEL_KIND_ORDER.every((kind) => a?.[kind] === b[kind]);

export const modelChoice = (kind: ModelKind, id: string): ModelChoice | undefined =>
  CHOICES[kind].find((m) => m.id === id);

export const modelName = (kind: ModelKind, id: string): string =>
  modelChoice(kind, id)?.name ?? (kind === "image" ? madeByImageModelName(id) : undefined) ?? id;

export const AUTO_LABEL = "Tự động";

export function modelsLabel(models: JobModels): string {
  const speech = modelName("speech", models.speech);
  const motion = models.motion === models.speech ? [] : [modelName("motion", models.motion)];
  return [speech, ...motion, modelName("image", models.image)].join(", ");
}

export function withModel(chosen: SeriesModels | undefined, kind: ModelKind, id: string | null) {
  const { [kind]: _, ...rest } = chosen ?? {};
  return seriesModels(id ? { ...rest, [kind]: id } : rest) ?? {};
}

export type PriceUnit = "picture" | "second" | "clip";

export interface UnitPrice {
  usd: number;
  unit: PriceUnit;
}

export function unitPrice(kind: ModelKind, id: string, rates: ClipRates): UnitPrice {
  if (kind === "image") return { usd: imageModel(id).fallbackUsd, unit: "picture" };
  if (kind === "sound") {
    const { price } = soundModel(id);
    return "usdPerClip" in price
      ? { usd: price.usdPerClip, unit: "clip" }
      : { usd: price.usdPerSec, unit: "second" };
  }
  return { usd: unitUsdPerSec(videoModel(id), kind, rates), unit: "second" };
}

const UNIT_LABEL: Record<PriceUnit, string> = { picture: "ảnh", second: "giây", clip: "đoạn" };

const perReferenceOf = (kind: ModelKind, id: string) =>
  kind === "image" ? imageModel(id).perReference : undefined;

export function unitPriceLabel(kind: ModelKind, id: string, rates: ClipRates): string {
  if (perReferenceOf(kind, id)) {
    return `từ ${formatSmallCost(picturePrice(id, 1).usd)}/${UNIT_LABEL.picture}`;
  }
  const { usd, unit } = unitPrice(kind, id, rates);
  return `${formatSmallCost(usd)}/${UNIT_LABEL[unit]}`;
}

export const pictureRateText = (price: PerReferencePrice) =>
  `${formatSmallCost(price.baseUsd)} mỗi ảnh + ${formatSmallCost(price.usdPerReference)} cho mỗi ảnh tham chiếu`;

export const pictureRuleText = (price: PerReferencePrice) =>
  `Giá tăng theo số ảnh tham chiếu: ${pictureRateText(price)} (nhân vật, bối cảnh, sản phẩm). Ảnh có ít nhân vật và ít ảnh sản phẩm thì rẻ hơn.`;

const CLIP_PRICE_SOURCE = {
  measured: { rule: "Theo hóa đơn gần đây.", fact: "theo hóa đơn gần đây" },
  listed: { rule: "Giá niêm yết, chưa có hóa đơn.", fact: "giá niêm yết, chưa có hóa đơn" },
} as const;

const isVideoKind = (kind: ModelKind): kind is VideoRole => kind === "speech" || kind === "motion";

const clipPriceSource = (kind: VideoRole, id: string, rates: ClipRates) =>
  CLIP_PRICE_SOURCE[isMeasured(sideOf(videoModel(id), kind), rates) ? "measured" : "listed"];

export function unitPriceRule(kind: ModelKind, id: string, rates: ClipRates): string | null {
  if (isVideoKind(kind)) return clipPriceSource(kind, id, rates).rule;
  const price = perReferenceOf(kind, id);
  return price ? pictureRuleText(price) : null;
}

export function unitPriceFact(kind: ModelKind, id: string, rates: ClipRates): string | null {
  if (isVideoKind(kind)) return clipPriceSource(kind, id, rates).fact;
  const price = perReferenceOf(kind, id);
  return price ? pictureRateText(price) : null;
}

export const pictureSumText = (
  picture: PerReferencePrice & { references: number; referencesKnown: boolean },
) =>
  `${formatSmallCost(picture.baseUsd)} mỗi ảnh + ${picture.referencesKnown ? "" : "khoảng "}${picture.references} ảnh tham chiếu × ${formatSmallCost(picture.usdPerReference)}`;
