import type { ImageTake } from "./ipc";
import { MAX_CHARACTER_IMAGES } from "./ipc";
import { isPlaceModelId, isPlaceShape } from "./place-models";
import { cleanPlaceText } from "./place-prompt";

const TAKE_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/;

export const isImageTakeFile = (name: unknown): name is string =>
  typeof name === "string" && TAKE_FILE.test(name);

function cleanTake(raw: unknown): ImageTake | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isImageTakeFile(r.file)) return null;
  if (!isPlaceModelId(r.model) || !isPlaceShape(r.shape)) return null;
  if (typeof r.at !== "string" || Number.isNaN(Date.parse(r.at))) return null;
  const take: ImageTake = {
    file: r.file,
    model: r.model,
    shape: r.shape,
    prompt: cleanPlaceText(r.prompt),
    fromReference: r.fromReference === true,
    at: r.at,
  };
  const cost = r.costUsd;
  if (cost === null || (typeof cost === "number" && Number.isFinite(cost) && cost >= 0)) {
    take.costUsd = cost;
  }
  if (typeof r.costBilled === "boolean") take.costBilled = r.costBilled;
  return take;
}

export function cleanImageTakes(raw: unknown): ImageTake[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const takes: ImageTake[] = [];
  for (const entry of raw) {
    const take = cleanTake(entry);
    if (!take || seen.has(take.file)) continue;
    seen.add(take.file);
    takes.push(take);
  }
  return takes;
}

export function withVersionInUse<T>(
  images: readonly T[],
  version: T,
  versionFileOf: (image: T) => string | undefined,
  max = MAX_CHARACTER_IMAGES,
): T[] | null {
  const others = images.filter((image) => versionFileOf(image) === undefined);
  return others.length < max ? [version, ...others] : null;
}

export function withoutVersion<T>(
  takes: readonly ImageTake[],
  images: readonly T[],
  file: string,
  versionFileOf: (image: T) => string | undefined,
): { takes: ImageTake[]; images: T[] } {
  return {
    takes: takes.filter((t) => t.file !== file),
    images: images.filter((image) => versionFileOf(image) !== file),
  };
}

export const versionInUse = <T>(
  images: readonly T[],
  versionFileOf: (image: T) => string | undefined,
): string | null => images.map(versionFileOf).find((file) => file !== undefined) ?? null;
