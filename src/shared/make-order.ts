export type LeftOutWhy = "staging-failed" | "over-maximum" | "refused" | "gone";

export interface OrderStart {
  scriptId: string;
  usd: number;
}

export interface LeftOut {
  scriptId: string;
  why: LeftOutWhy;
}

export interface Reserved {
  day: string;
  usd: number;
}

export interface VideoOrder {
  scriptIds: string[];
  maxUsd: number;
  at: string;
  outside?: true;
  reserved?: Reserved;
  started: OrderStart[];
  leftOut: LeftOut[];
  endedAt?: string;
}

export type OrderScript =
  | { kind: "waiting" }
  | { kind: "staged"; usd: number }
  | { kind: "failed" }
  | { kind: "started"; usd: number }
  | { kind: "gone" };

export interface OrderStep {
  start: OrderStart[];
  seen: OrderStart[];
  leftOut: LeftOut[];
}

const MONEY_EPSILON = 0.000001;

export const settledIds = (order: VideoOrder): Set<string> =>
  new Set([...order.started.map((s) => s.scriptId), ...order.leftOut.map((l) => l.scriptId)]);

export const unsettledIds = (order: VideoOrder): string[] => {
  const settled = settledIds(order);
  return order.scriptIds.filter((id) => !settled.has(id));
};

export const usedUsd = (order: VideoOrder) => order.started.reduce((n, s) => n + s.usd, 0);

export const orderOpen = (order: VideoOrder | undefined): order is VideoOrder =>
  Boolean(order && !order.endedAt);

export function nextInOrder(
  order: VideoOrder,
  stateOf: (scriptId: string) => OrderScript,
): OrderStep {
  const step: OrderStep = { start: [], seen: [], leftOut: [] };
  let running = usedUsd(order);
  let overMaximum = false;
  for (const scriptId of unsettledIds(order)) {
    const state = stateOf(scriptId);
    if (state.kind === "started") {
      step.seen.push({ scriptId, usd: state.usd });
      running += state.usd;
    } else if (state.kind === "failed") {
      step.leftOut.push({ scriptId, why: "staging-failed" });
    } else if (state.kind === "gone") {
      step.leftOut.push({ scriptId, why: "gone" });
    } else if (overMaximum) {
      step.leftOut.push({ scriptId, why: "over-maximum" });
    } else if (state.kind === "waiting") {
      break;
    } else if (running + state.usd <= order.maxUsd + MONEY_EPSILON) {
      step.start.push({ scriptId, usd: state.usd });
      running += state.usd;
    } else {
      overMaximum = true;
      step.leftOut.push({ scriptId, why: "over-maximum" });
    }
  }
  return step;
}

export function recorded(
  order: VideoOrder,
  started: readonly OrderStart[],
  leftOut: readonly LeftOut[],
  now: string,
): VideoOrder {
  const next: VideoOrder = {
    ...order,
    started: [...order.started, ...started],
    leftOut: [...order.leftOut, ...leftOut],
  };
  return unsettledIds(next).length === 0 && !next.endedAt ? { ...next, endedAt: now } : next;
}

export const stoppedOrder = (order: VideoOrder, now: string): VideoOrder =>
  order.endedAt ? order : { ...order, endedAt: now };

export const unusedUsd = (order: VideoOrder) =>
  order.reserved ? Math.max(0, order.reserved.usd - usedUsd(order)) : 0;
