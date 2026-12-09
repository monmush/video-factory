import { describe, expect, it } from "vitest";
import { calculated } from "./cost/rates";
import { afterFailedDelivery, ORDER_KEPT_MS, orderMove, type PaidOrder } from "./paid-order";

const AT = "2026-12-09T03:00:00.000Z";
const now = Date.parse(AT) + 60_000;
const order = (over: Partial<PaidOrder> = {}): PaidOrder => ({
  at: AT,
  kind: "still",
  failedDeliveries: 0,
  ...over,
});
const paid = { data: { images: [] }, cost: calculated(0.04) };

describe("a paid order", () => {
  it("is sent when nothing was ordered", () => {
    expect(orderMove(undefined, now)).toBe("send");
  });

  it("is looked for at fal when only its attempt was written", () => {
    expect(orderMove(order({ attempt: "a" }), now)).toBe("find-out");
  });

  it("is collected, not bought again, once fal gave it an id", () => {
    expect(orderMove(order({ attempt: "a", endpoint: "e", requestId: "r" }), now)).toBe("collect");
  });

  it("is delivered from its saved result", () => {
    const collected = order({ endpoint: "e", requestId: "r", result: paid });
    expect(orderMove(collected, now)).toBe("deliver");
  });

  it("is bought anew after a week, when fal no longer keeps the result", () => {
    const old = order({ endpoint: "e", requestId: "r", result: paid });
    expect(orderMove(old, Date.parse(AT) + ORDER_KEPT_MS + 1)).toBe("send");
  });

  it("keeps its result through two failed deliveries and is forgotten at the third", () => {
    const first = afterFailedDelivery(order({ result: paid }));
    const second = first && afterFailedDelivery(first);
    expect(second?.result).toEqual(paid);
    expect(second && afterFailedDelivery(second)).toBeNull();
  });
});
