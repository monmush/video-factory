import { AsyncLocalStorage } from "node:async_hooks";

export const PAID_FROM_OUTSIDE =
  "Việc tốn tiền chỉ người dùng tự bấm trong M5 Studio. Báo người dùng cần bấm gì.";

export class PaidFromOutside extends Error {
  constructor() {
    super(PAID_FROM_OUTSIDE);
  }
}

const outside = new AsyncLocalStorage<true>();

export const asOutsideWork = <T>(work: () => T): T => outside.run(true, work);

export const asOwnerWork = <T>(work: () => T): T => outside.exit(work);

export const isOutsideWork = () => outside.getStore() === true;

export function refusePaidFromOutside(): void {
  if (isOutsideWork()) throw new PaidFromOutside();
}
