import { z } from "zod";
import { formatBytes } from "./disk-room";
import { isSafeSegment } from "./safe-segment";
import { INVALID_SHARE_MESSAGE, NEWER_SHARE_MESSAGE } from "./setup-share";

export const DATA_COPY_FORMAT = "video-factory-data";
export const DATA_COPY_VERSION = 1;
export const DATA_COPY_FILE = "data.json";
export const DATA_COPY_EXTENSION = "vfdata";
export const DATA_COPY_FOLDERS: ReadonlySet<string> = new Set([
  "activity",
  "assets",
  "logs",
  "media",
  "voices",
]);
export const COPY_ROOM_MARGIN_BYTES = 256 * 1024 * 1024;

const NEVER_COPIED_AT_TOP: ReadonlySet<string> = new Set([
  "secrets.json",
  "storage.json",
  "orders.json",
  DATA_COPY_FILE,
]);
const RECORD_FILE = /\.jsonl?$/;
const UNFINISHED_FILE = /\.(tmp|part|download)$|\.tmp\./;

export interface DataCopyManifest {
  format: typeof DATA_COPY_FORMAT;
  version: typeof DATA_COPY_VERSION;
  createdAt: string;
  appVersion: string;
  install: string;
  platform: string;
  arch: string;
  files: number;
  bytes: number;
  skipped: number;
}

export type CopyDecision = "copy" | "leave" | "unsafe-name";

const leftAside = (segment: string) => segment.startsWith(".") || UNFINISHED_FILE.test(segment);

export function copyDecision(path: string): CopyDecision {
  const parts = path.split("/");
  const [top = "", ...rest] = parts;
  const inScope = rest.length === 0 ? RECORD_FILE.test(top) : DATA_COPY_FOLDERS.has(top);
  if (!inScope || NEVER_COPIED_AT_TOP.has(path)) return "leave";
  if (!parts.every(isSafeSegment)) return "unsafe-name";
  return parts.some(leftAside) ? "leave" : "copy";
}

export const belongsInDataCopy = (path: string) => copyDecision(path) === "copy";

const manifestSchema = z.looseObject({
  format: z.literal(DATA_COPY_FORMAT),
  version: z.literal(DATA_COPY_VERSION),
  createdAt: z.string(),
  appVersion: z.string(),
  install: z.string(),
  platform: z.string(),
  arch: z.string(),
  files: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
  skipped: z.number().int().nonnegative().optional(),
});

const versionSchema = z.looseObject({ format: z.literal(DATA_COPY_FORMAT), version: z.number() });

export function parseDataCopyManifest(raw: unknown): DataCopyManifest {
  const header = versionSchema.safeParse(raw);
  if (header.success && header.data.version > DATA_COPY_VERSION) {
    throw new Error(NEWER_SHARE_MESSAGE);
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) throw new Error(INVALID_SHARE_MESSAGE);
  return { ...parsed.data, skipped: parsed.data.skipped ?? 0 };
}

export function copyRoomShortfall(
  freeBytes: number,
  copyBytes: number,
  purpose: "export" | "open",
): string | null {
  const needed = copyBytes + COPY_ROOM_MARGIN_BYTES;
  if (freeBytes >= needed) return null;
  const doing = purpose === "export" ? "xuất dữ liệu" : "mở bản sao";
  return `Máy chỉ còn ${formatBytes(freeBytes)} trống, cần khoảng ${formatBytes(needed)} để ${doing}.`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dataCopyProfileName(createdAt: string): string {
  const at = new Date(createdAt);
  const when = Number.isNaN(at.getTime())
    ? ""
    : ` ${pad(at.getDate())}-${pad(at.getMonth() + 1)} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return `Dữ liệu${when}`;
}
