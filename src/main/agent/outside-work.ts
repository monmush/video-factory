import { AsyncLocalStorage } from "node:async_hooks";

export const PAID_FROM_OUTSIDE =
  "Việc tốn tiền từ ngoài chỉ bắt đầu được qua công cụ có báo giá, sau khi người dùng đồng ý giá.";

export class PaidFromOutside extends Error {
  constructor() {
    super(PAID_FROM_OUTSIDE);
  }
}

type OutsideKind = "free" | "quoted";

const outside = new AsyncLocalStorage<OutsideKind>();

export const asOutsideWork = <T>(work: () => T): T => outside.run("free", work);

export const asQuotedWork = <T>(work: () => T): T => outside.run("quoted", work);

export const asOwnerWork = <T>(work: () => T): T => outside.exit(work);

export const isOutsideWork = () => outside.getStore() !== undefined;

export function refusePaidFromOutside(): void {
  if (outside.getStore() === "free") throw new PaidFromOutside();
}
