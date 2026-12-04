import type { Asset, AssetImage, PictureMade } from "./ipc";
import { isPictureModelId, isPictureShape } from "./picture-models";

export function cleanMade(raw: unknown): PictureMade | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (!isPictureModelId(r.model) || !isPictureShape(r.shape)) return undefined;
  if (typeof r.at !== "string" || Number.isNaN(Date.parse(r.at))) return undefined;
  const made: PictureMade = { model: r.model, shape: r.shape, at: r.at };
  const cost = r.costUsd;
  if (cost === null || (typeof cost === "number" && Number.isFinite(cost) && cost >= 0)) {
    made.costUsd = cost;
  }
  if (r.costBilled === true) made.costBilled = true;
  return made;
}

export type SavedPictures = Omit<Asset, "images"> & {
  images: (AssetImage & { made?: unknown })[];
  imageTakes?: unknown;
};

const takeFor = (takes: unknown, file: string): unknown =>
  Array.isArray(takes)
    ? takes.find((t) => t && typeof t === "object" && (t as { file?: unknown }).file === file)
    : undefined;

export function withMadePictures(saved: SavedPictures): Asset {
  const { imageTakes, images, ...rest } = saved;
  return {
    ...rest,
    images: images.map(({ made, ...image }) => {
      const kept = cleanMade(made ?? takeFor(imageTakes, image.file));
      return kept ? { ...image, made: kept } : image;
    }),
  };
}
