import { isMediaFile } from "../shared/video-storage";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const SETTLED_MS = 10 * MINUTE_MS;
export const SMALLEST_SHARED_BYTES = 64 * 1024;

export interface FileFacts {
  path: string;
  size: number;
  changedMs: number;
}

export const settled = (file: Pick<FileFacts, "changedMs">, now: number) =>
  now - file.changedMs > SETTLED_MS;

export function orphanLookFiles<T extends { name: string; changedMs: number }>(
  files: readonly T[],
  stills: readonly string[],
  now: number,
): T[] {
  const kept = new Set(stills);
  return files.filter((f) => isMediaFile(f.name) && !kept.has(f.name) && settled(f, now));
}

const LEFTOVER_PATTERNS = {
  assets: [/\.part$/],
  voices: [/\.tmp\.mp3$/, /\.download$/],
} as const;

export function isOldLeftover(
  place: keyof typeof LEFTOVER_PATTERNS,
  name: string,
  changedMs: number,
  now: number,
): boolean {
  return now - changedMs > DAY_MS && LEFTOVER_PATTERNS[place].some((p) => p.test(name));
}

export const worthSharing = (name: string, file: Pick<FileFacts, "size">) =>
  isMediaFile(name) && file.size >= SMALLEST_SHARED_BYTES;

export const stillBeingWritten = (file: Pick<FileFacts, "changedMs">, now: number) =>
  now - file.changedMs <= MINUTE_MS;

export function sameSizeGroups<T extends Pick<FileFacts, "size">>(files: readonly T[]): T[][] {
  const bySize = new Map<number, T[]>();
  for (const file of files) bySize.set(file.size, [...(bySize.get(file.size) ?? []), file]);
  return [...bySize.values()].filter((group) => group.length > 1);
}

export interface SharePlan {
  source: string;
  targets: string[];
}

export function sharePlans(hashed: readonly { path: string; hash: string }[]): SharePlan[] {
  const byHash = new Map<string, string[]>();
  for (const { path, hash } of hashed) byHash.set(hash, [...(byHash.get(hash) ?? []), path]);
  return [...byHash.values()]
    .filter((paths) => paths.length > 1)
    .map((paths) => {
      const [source, ...targets] = [...paths].sort();
      return { source: source as string, targets };
    });
}
