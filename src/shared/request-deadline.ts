export const STILL_DEADLINE_MS = 30 * 60_000;
export const CLIP_DEADLINE_MS = 90 * 60_000;
export const SOUND_DEADLINE_MS = 10 * 60_000;
export const VOICE_DEADLINE_MS = 10 * 60_000;
export const TEXT_DEADLINE_MS = 10 * 60_000;

export type RequestKind = "still" | "clip" | "sound" | "voice" | "text";

const DEADLINES: Record<RequestKind, number> = {
  still: STILL_DEADLINE_MS,
  clip: CLIP_DEADLINE_MS,
  sound: SOUND_DEADLINE_MS,
  voice: VOICE_DEADLINE_MS,
  text: TEXT_DEADLINE_MS,
};

export const deadlineMs = (kind: RequestKind) => DEADLINES[kind];

export function requestOverdue(
  kind: RequestKind,
  submittedAt: string | undefined,
  nowMs: number,
): boolean {
  const sent = submittedAt ? Date.parse(submittedAt) : Number.NaN;
  return Number.isFinite(sent) && nowMs - sent > DEADLINES[kind];
}

export type PollAnswer = "pending" | "failed" | "done";

export const gaveNoAnswerInTime = (
  kind: RequestKind,
  submittedAt: string | undefined,
  nowMs: number,
  answer: PollAnswer,
) => answer === "pending" && requestOverdue(kind, submittedAt, nowMs);

export const CANCEL_GRACE_MS = 10 * 60_000;

export type PastDeadline = "cancel" | "wait" | "give-up";

export interface CancelAsked {
  requestId: string;
  at: string;
  unconfirmed?: true;
}

export const cancelAskedFor = (item: { requestId?: string; cancelAsked?: CancelAsked }) =>
  item.requestId && item.cancelAsked?.requestId === item.requestId ? item.cancelAsked : undefined;

export function pastDeadline(
  kind: RequestKind,
  submittedAt: string | undefined,
  cancelAskedAt: string | undefined,
  nowMs: number,
  answer: PollAnswer,
): PastDeadline | null {
  if (!gaveNoAnswerInTime(kind, submittedAt, nowMs, answer)) return null;
  const asked = cancelAskedAt ? Date.parse(cancelAskedAt) : Number.NaN;
  if (!Number.isFinite(asked)) return "cancel";
  return nowMs - asked < CANCEL_GRACE_MS ? "wait" : "give-up";
}

export const timedOutMessage = (kind: RequestKind) =>
  `Quá ${Math.round(DEADLINES[kind] / 60_000)} phút không có kết quả, đã hủy yêu cầu`;

const GONE_STATUS = new Set([401, 403, 404, 410]);

export const resultLinkGone = (status: unknown) =>
  typeof status === "number" && GONE_STATUS.has(status);

export function downloadFailedMessage(status: number | undefined): string {
  if (status !== undefined && GONE_STATUS.has(status)) {
    return "Kết quả đã trả tiền nhưng liên kết tải đã hết hạn, không tải được nữa";
  }
  return status === undefined
    ? "Không tải được kết quả đã trả tiền"
    : `Không tải được kết quả đã trả tiền (lỗi ${status})`;
}

export const unreadableResultMessage = (reason: string) =>
  `Kết quả tải về không dùng được: ${reason}`;
