import { join } from "node:path";
import type { ImageRef } from "../shared/ipc";
import { assetDir, imageRefPath } from "./media";
import { getWorkspace } from "./store";

export async function pictureRefPath(ref: ImageRef): Promise<string> {
  if (ref.source === "staged") return imageRefPath(ref);
  const image = (await getWorkspace()).assets
    .find((a) => a.id === ref.assetId)
    ?.images.find((i) => i.id === ref.id);
  if (!image) throw new Error(`Image not found: ${ref.id}`);
  return join(
    assetDir(ref.assetId),
    ref.restore && image.original ? image.original.file : image.file,
  );
}
