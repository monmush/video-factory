import { PLACE_PICTURE_SHAPE } from "../../shared/cost/place-picture-cost";
import type { Asset, PictureMade } from "../../shared/ipc";
import { PLACE_GONE } from "../../shared/series-place";
import { changeAsset } from "../assets";
import { makePicture } from "../picture-maker";
import { checkPlace } from "../place-check";
import { getWorkspace } from "../store";

const making = new Map<string, Promise<PictureMade | null>>();

async function drawPlace(place: Asset): Promise<PictureMade> {
  const { made, image } = await makePicture({
    kind: "environment",
    text: place.description,
    name: place.name,
    model: null,
    shape: PLACE_PICTURE_SHAPE,
    change: null,
    referencePath: null,
  });
  await changeAsset(place.id, (current) => ({
    kind: current.kind,
    name: current.name,
    handle: current.handle,
    description: current.description,
    images: [
      { source: "staged", id: image.id, origin: "ai", made },
      ...current.images.map((i) => ({ source: "asset" as const, assetId: current.id, id: i.id })),
    ],
  }));
  void checkPlace(place.id).catch((e) => console.warn("[place] check failed:", e));
  console.log(`[video] drew the place “${place.name}”`);
  return made;
}

async function drawUnlessThere(placeId: string): Promise<PictureMade | null> {
  const place = (await getWorkspace()).assets.find((a) => a.id === placeId);
  if (!place) throw new Error(PLACE_GONE);
  return place.images.length ? null : drawPlace(place);
}

export function pictureForPlace(placeId: string): Promise<PictureMade | null> {
  const before = making.get(placeId) ?? Promise.resolve(null);
  const mine = before.catch(() => null).then(() => drawUnlessThere(placeId));
  making.set(placeId, mine);
  void mine
    .finally(() => {
      if (making.get(placeId) === mine) making.delete(placeId);
    })
    .catch(() => undefined);
  return mine;
}
