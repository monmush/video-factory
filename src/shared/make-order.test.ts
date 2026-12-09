import { describe, expect, it } from "vitest";
import {
  nextInOrder,
  type OrderScript,
  recorded,
  unsettledIds,
  unusedUsd,
  usedUsd,
  type VideoOrder,
} from "./make-order";

const NOW = "2026-12-09T10:00:00.000Z";

const order = (
  scriptIds: string[],
  maxUsd: number,
  more: Partial<VideoOrder> = {},
): VideoOrder => ({
  scriptIds,
  maxUsd,
  at: NOW,
  started: [],
  leftOut: [],
  ...more,
});

const states =
  (given: Record<string, OrderScript>) =>
  (id: string): OrderScript =>
    given[id] ?? { kind: "waiting" };

function playOut(start: VideoOrder, given: Record<string, OrderScript>): VideoOrder {
  const step = nextInOrder(start, states(given));
  return recorded(start, [...step.seen, ...step.start], step.leftOut, NOW);
}

describe("an order of videos", () => {
  it("never starts more than its maximum, and leaves the rest out in board order", () => {
    const made = playOut(order(["a", "b", "c", "d"], 10), {
      a: { kind: "staged", usd: 4 },
      b: { kind: "staged", usd: 5 },
      c: { kind: "staged", usd: 2 },
      d: { kind: "staged", usd: 0.5 },
    });
    expect(made.started.map((s) => s.scriptId)).toEqual(["a", "b"]);
    expect(made.leftOut).toEqual([
      { scriptId: "c", why: "over-maximum" },
      { scriptId: "d", why: "over-maximum" },
    ]);
    expect(usedUsd(made)).toBeLessThanOrEqual(made.maxUsd);
    expect(made.endedAt).toBe(NOW);
  });

  it("waits for an earlier script still staging before starting a later one", () => {
    const step = nextInOrder(
      order(["a", "b"], 50),
      states({ a: { kind: "waiting" }, b: { kind: "staged", usd: 3 } }),
    );
    expect(step.start).toEqual([]);
  });

  it("lets a failed staging go without holding back the scripts after it", () => {
    const made = playOut(order(["a", "b"], 50), {
      a: { kind: "failed" },
      b: { kind: "staged", usd: 3 },
    });
    expect(made.leftOut).toEqual([{ scriptId: "a", why: "staging-failed" }]);
    expect(made.started).toEqual([{ scriptId: "b", usd: 3 }]);
  });

  it("after a restart starts nothing twice and forgets nothing still to stage", () => {
    const before = order(["a", "b", "c"], 20, { started: [{ scriptId: "a", usd: 6 }] });
    const step = nextInOrder(
      before,
      states({
        a: { kind: "started", usd: 6 },
        b: { kind: "started", usd: 7 },
        c: { kind: "waiting" },
      }),
    );
    expect(step.start).toEqual([]);
    expect(step.seen).toEqual([{ scriptId: "b", usd: 7 }]);
    const after = recorded(before, step.seen, step.leftOut, NOW);
    expect(unsettledIds(after)).toEqual(["c"]);
    expect(after.endedAt).toBeUndefined();
    const last = nextInOrder(after, states({ c: { kind: "staged", usd: 8 } }));
    expect(last.start).toEqual([]);
    expect(last.leftOut).toEqual([{ scriptId: "c", why: "over-maximum" }]);
  });

  it("gives back what the started videos did not use of the reserved amount", () => {
    const made = order(["a"], 13, {
      reserved: { day: "2026-12-09", usd: 13 },
      started: [{ scriptId: "a", usd: 9.5 }],
    });
    expect(unusedUsd(made)).toBeCloseTo(3.5);
  });
});
