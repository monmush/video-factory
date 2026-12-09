import { AsyncLocalStorage } from "node:async_hooks";
import type { Reservation } from "./spend-limit";

export const PAID_FROM_OUTSIDE =
  "Việc tốn tiền từ ngoài chỉ bắt đầu được qua công cụ có báo giá, trong giới hạn mỗi ngày người dùng đặt.";

export class PaidFromOutside extends Error {
  constructor() {
    super(PAID_FROM_OUTSIDE);
  }
}

export interface QuotedRecord {
  submitted: boolean;
  reserved?: Reservation;
}

type OutsideKind = { kind: "free" } | { kind: "quoted"; record: QuotedRecord };

const outside = new AsyncLocalStorage<OutsideKind>();

export const asOutsideWork = <T>(work: () => T): T => outside.run({ kind: "free" }, work);

export const asQuotedWork = <T>(record: QuotedRecord, work: () => T): T =>
  outside.run({ kind: "quoted", record }, work);

export const asOwnerWork = <T>(work: () => T): T => outside.exit(work);

export const isOutsideWork = () => outside.getStore() !== undefined;

export function quotedReservation(): Reservation | undefined {
  const store = outside.getStore();
  return store?.kind === "quoted" ? store.record.reserved : undefined;
}

export function notePaidSubmission(): void {
  const store = outside.getStore();
  if (store?.kind === "free") throw new PaidFromOutside();
  if (store?.kind === "quoted") store.record.submitted = true;
}
