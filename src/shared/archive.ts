import type { Session } from "./ipc";

export const ARCHIVE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export const PACKED_NO_FIX = `Video này đã lưu trữ quá ${ARCHIVE_DAYS} ngày, không sửa từng cảnh được nữa`;

export function daysUntilPacked(session: Pick<Session, "archivedAt">, now: number): number | null {
  if (!session.archivedAt) return null;
  const left = Date.parse(session.archivedAt) + ARCHIVE_DAYS * DAY_MS - now;
  return left > 0 ? Math.ceil(left / DAY_MS) : 0;
}

export const dueForPacking = (session: Pick<Session, "archivedAt">, now: number) =>
  daysUntilPacked(session, now) === 0;
