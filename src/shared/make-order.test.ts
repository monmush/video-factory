import { describe, expect, it } from "vitest";
import {
  nextInOrder,
  type OrderScript,
  outsideOpenOrder,
  recorded,
  stoppedByHand,
  toStageAgain,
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
    given[id] ?? { kind: "staging" };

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
      states({ a: { kind: "staging" }, b: { kind: "staged", usd: 3 } }),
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
        c: { kind: "staging" },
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

  it("asks again for a script whose staging was dropped by an edit, and waits while it stages", () => {
    const start = order(["a", "b"], 50);
    const edited = states({ a: { kind: "unstaged" }, b: { kind: "staged", usd: 3 } });
    expect(toStageAgain(start, edited)).toEqual(["a"]);
    const stagingAgain = nextInOrder(
      start,
      states({ a: { kind: "staging" }, b: { kind: "staged", usd: 3 } }),
    );
    expect(stagingAgain.start).toEqual([]);
    expect(stagingAgain.leftOut).toEqual([]);
  });

  it("leaves out a script whose staging cannot begin, and the later ones go on", () => {
    const made = playOut(order(["a", "b"], 50), {
      a: { kind: "unstaged" },
      b: { kind: "staged", usd: 3 },
    });
    expect(made.leftOut).toEqual([{ scriptId: "a", why: "staging-failed" }]);
    expect(made.started).toEqual([{ scriptId: "b", usd: 3 }]);
  });

  it("leaves out at once a script whose staging was stopped by hand", () => {
    const stopped = stoppedByHand(order(["a", "b"], 50), "a", NOW);
    expect(stopped.leftOut).toEqual([{ scriptId: "a", why: "staging-failed" }]);
    const made = playOut(stopped, { b: { kind: "staged", usd: 3 } });
    expect(made.started).toEqual([{ scriptId: "b", usd: 3 }]);
    expect(made.endedAt).toBe(NOW);
  });

  it("leaves out a staged video with a step of unknown price without holding back the rest", () => {
    const made = playOut(order(["a", "b"], 50), {
      a: { kind: "unpriced" },
      b: { kind: "staged", usd: 3 },
    });
    expect(made.leftOut).toEqual([{ scriptId: "a", why: "unknown-price" }]);
    expect(made.started).toEqual([{ scriptId: "b", usd: 3 }]);
  });

  it("leaves out a staged video whose place is gone, so its price leaves room for the next", () => {
    const made = playOut(order(["a", "b"], 5), {
      a: { kind: "placeGone" },
      b: { kind: "staged", usd: 4 },
    });
    expect(made.leftOut).toEqual([{ scriptId: "a", why: "place-gone" }]);
    expect(made.started).toEqual([{ scriptId: "b", usd: 4 }]);
  });

  it("leaves a video over its budget out for the operator to choose, and starts the next", () => {
    const made = playOut(order(["a", "b"], 10), {
      a: { kind: "overBudget" },
      b: { kind: "staged", usd: 2 },
    });
    expect(made.leftOut).toEqual([{ scriptId: "a", why: "over-budget" }]);
    expect(made.started).toEqual([{ scriptId: "b", usd: 2 }]);
  });

  it("counts a video found started toward the maximum", () => {
    const step = nextInOrder(
      order(["a", "b"], 10),
      states({ a: { kind: "started", usd: 7 }, b: { kind: "staged", usd: 5 } }),
    );
    expect(step.start).toEqual([]);
    expect(step.leftOut).toEqual([{ scriptId: "b", why: "over-maximum" }]);
  });

  it("keeps a batch press away from the scripts an open order still has to start", () => {
    const open = order(["a", "b", "c"], 50, { started: [{ scriptId: "a", usd: 4 }] });
    expect(outsideOpenOrder(["a", "b", "c", "old"], open)).toEqual(["a", "old"]);
    expect(outsideOpenOrder(["b", "old"], { ...open, endedAt: NOW })).toEqual(["b", "old"]);
  });

  it("gives back what the started videos did not use of the reserved amount", () => {
    const made = order(["a"], 13, {
      reserved: { day: "2026-12-09", usd: 13 },
      started: [{ scriptId: "a", usd: 9.5 }],
    });
    expect(unusedUsd(made)).toBeCloseTo(3.5);
  });
});
