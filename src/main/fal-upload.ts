import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { nativeImage } from "electron";
import type { Fal } from "./fal";
import { withProviderReason } from "./fal-queue";

async function toUploadBlob(path: string, maxSide: number): Promise<Blob> {
  const image = nativeImage.createFromPath(path);
  if (!image.isEmpty()) {
    const { width, height } = image.getSize();
    const scaled =
      Math.max(width, height) > maxSide
        ? image.resize(width >= height ? { width: maxSide } : { height: maxSide })
        : image;
    return new Blob([new Uint8Array(scaled.toPNG())], { type: "image/png" });
  }
  return new Blob([new Uint8Array(await readFile(path))]);
}

async function upload(fal: Fal, file: Blob): Promise<string> {
  try {
    return await fal.storage.upload(file);
  } catch (error) {
    throw withProviderReason(error);
  }
}

export function uploadImages(fal: Fal, paths: string[], maxSide = 1536): Promise<string[]> {
  return Promise.all(paths.map(async (p) => upload(fal, await toUploadBlob(p, maxSide))));
}

export async function uploadFile(fal: Fal, path: string, type: string): Promise<string> {
  return upload(fal, new File([new Uint8Array(await readFile(path))], basename(path), { type }));
}
