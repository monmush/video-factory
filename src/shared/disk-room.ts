const MB = 1024 * 1024;
const GB = 1024 * MB;

export const ROOM_RESERVE_BYTES = GB;
export const ROOM_PER_VIDEO_BYTES = 150 * MB;

export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1).replace(".", ",")} GB`;
  if (bytes <= 0) return "0 MB";
  return `${Math.max(1, Math.round(bytes / MB))} MB`;
}

export function roomShortfall(freeBytes: number, videos: number): string | null {
  const needed = ROOM_RESERVE_BYTES + videos * ROOM_PER_VIDEO_BYTES;
  if (freeBytes >= needed) return null;
  return `Máy chỉ còn ${formatBytes(freeBytes)} trống, cần khoảng ${formatBytes(needed)} để tạo ${videos} video.`;
}
