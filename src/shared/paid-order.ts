import type { ResultCost } from "./cost/rates";
import type { RequestKind } from "./request-deadline";

export interface PaidOrder {
  at: string;
  kind: RequestKind;
  endpoint?: string;
  attempt?: string;
  requestId?: string;
  result?: { data: unknown; cost: ResultCost };
  failedDeliveries: number;
}

export const MAX_FAILED_DELIVERIES = 3;
export const ORDER_KEPT_MS = 7 * 24 * 60 * 60_000;

export type OrderMove = "send" | "find-out" | "collect" | "deliver";

export const orderOutdated = (order: PaidOrder, nowMs: number) => {
  const at = Date.parse(order.at);
  return !Number.isFinite(at) || nowMs - at > ORDER_KEPT_MS;
};

export function orderMove(order: PaidOrder | undefined, nowMs: number): OrderMove {
  if (!order || orderOutdated(order, nowMs)) return "send";
  if (order.result) return "deliver";
  if (order.requestId && order.endpoint) return "collect";
  return order.attempt ? "find-out" : "send";
}

export function afterFailedDelivery(order: PaidOrder): PaidOrder | null {
  const failedDeliveries = order.failedDeliveries + 1;
  return failedDeliveries >= MAX_FAILED_DELIVERIES ? null : { ...order, failedDeliveries };
}
