import { checkPlace } from "./place-check";
import * as video from "./video/runner";

export const followVoices = () =>
  void video.followVoices().catch((e) => console.warn("[video] voices:", e.message));

export function afterAssetSaved<T extends { id: string; kind: string }>(asset: T): T {
  if (asset.kind === "environment") {
    void checkPlace(asset.id).catch((e) => console.warn("[place] check failed:", e));
  }
  if (asset.kind === "character") followVoices();
  return asset;
}
