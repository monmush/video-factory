import {
  type AngleId,
  type Asset,
  type AssetKind,
  type ImageOrigin,
  type ImageRef,
  mediaUrl,
  type PictureMade,
  type PlaceFinding,
  type StagedImage,
} from "@shared/ipc";
import type { PictureKind } from "@shared/picture-prompt";

export interface DraftImage {
  key: string;
  ref: ImageRef;
  url: string;
  origin: ImageOrigin;
  angle?: AngleId;
  check?: PlaceFinding | null;
  original?: DraftImage;
  isCutout?: boolean;
  made?: PictureMade;
}

export const usesComposer = (kind: AssetKind): kind is PictureKind =>
  kind === "environment" || kind === "character";

export const fromStaged = (
  s: StagedImage,
  origin: ImageOrigin = "upload",
  angle?: AngleId,
): DraftImage => ({
  key: s.id,
  ref: { source: "staged", id: s.id },
  url: s.url,
  origin,
  angle,
});

export const fromAsset = (asset: Asset): DraftImage[] =>
  asset.images.map((img) => {
    const isCutout = Boolean(img.cutout) && img.cutout?.file === img.file;
    return {
      key: img.id,
      ref: { source: "asset", assetId: asset.id, id: img.id },
      url: mediaUrl.asset(asset.id, img.file),
      origin: img.origin ?? "upload",
      angle: img.angle,
      check: img.placeCheck,
      isCutout,
      made: img.made,
      original: img.original && {
        key: img.id,
        ref: { source: "asset", assetId: asset.id, id: img.id, restore: true },
        url: mediaUrl.asset(asset.id, img.original.file),
        origin: img.original.origin ?? "upload",
        angle: img.angle,
        check: img.original.placeCheck ?? null,
      },
    };
  });

export const toRef = (image: DraftImage): ImageRef => {
  if (image.ref.source === "staged")
    return { ...image.ref, origin: image.origin, angle: image.angle, made: image.made };
  return { ...image.ref, angle: image.angle };
};
