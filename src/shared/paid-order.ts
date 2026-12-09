import type { ResultCost } from "./cost/rates";
import { deadlineMs, type RequestKind } from "./request-deadline";

export interface PaidOrder {
  at: string;
  kind: RequestKind;
  endpoint?: string;
  attempt?: string;
  requestId?: string;
  result?: { data: unknown; cost: ResultCost };
}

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

const knownKind = (kind: unknown) =>
  typeof kind === "string" && typeof deadlineMs(kind as RequestKind) === "number";

const isOrder = (value: unknown): value is PaidOrder =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PaidOrder).at === "string" &&
  knownKind((value as PaidOrder).kind);

export function ordersFrom(parsed: unknown): Record<string, PaidOrder> | null {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const entries = Object.entries(parsed);
  return entries.every(([, order]) => isOrder(order)) ? Object.fromEntries(entries) : null;
}
