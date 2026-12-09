import { describe, expect, it } from "vitest";
import { type BatchesSeen, watchBatches, worthTelling } from "./batch-outcome";
import type { JobStatus } from "./video-job";

const job = (scriptId: string, status: JobStatus, sessionId = "s1") => ({
  sessionId,
  scriptId,
  status,
});

function settle(steps: ReturnType<typeof job>[][]) {
  let seen: BatchesSeen = {};
  return steps.map((jobs) => {
    const next = watchBatches(seen, jobs);
    seen = next.seen;
    return next.settled;
  });
}

describe("watchBatches", () => {
  it("says nothing while any video of the batch is still being made", () => {
    const [started, oneDone] = settle([
      [job("a", "running"), job("b", "waiting"), job("c", "waiting"), job("d", "waiting")],
      [job("a", "done"), job("b", "running"), job("c", "waiting"), job("d", "waiting")],
    ]);
    expect(started).toEqual([]);
    expect(oneDone).toEqual([]);
  });

  it("settles a finished batch once with its counts", () => {
    const finished = [job("a", "done"), job("b", "done"), job("c", "done"), job("d", "failed")];
    const [, settled, again] = settle([
      [job("a", "running"), job("b", "running"), job("c", "waiting"), job("d", "waiting")],
      finished,
      finished,
    ]);
    expect(settled).toEqual([{ sessionId: "s1", done: 3, failed: 1, review: 0 }]);
    expect(again).toEqual([]);
  });

  it("counts a video that joined the running batch later", () => {
    const [, , settled] = settle([
      [job("a", "running"), job("b", "idle")],
      [job("a", "running"), job("b", "waiting")],
      [job("a", "done"), job("b", "review")],
    ]);
    expect(settled).toEqual([{ sessionId: "s1", done: 1, failed: 0, review: 1 }]);
  });

  it("does not tell about a batch the user stopped entirely", () => {
    const [, settled] = settle([
      [job("a", "running"), job("b", "waiting")],
      [job("a", "stopped"), job("b", "idle")],
    ]);
    expect(settled).toHaveLength(1);
    expect(settled?.every(worthTelling)).toBe(false);
  });

  it("counts an ordered script whose staging failed as a failed video, once the order settles", () => {
    let seen: BatchesSeen = {};
    const steps: [ReturnType<typeof job>[], BatchesSeen][] = [
      [[job("a", "idle"), job("b", "idle")], { s1: ["a", "b"] }],
      [[job("a", "failed"), job("b", "running")], {}],
      [[job("a", "failed"), job("b", "done")], {}],
    ];
    const settled = steps.map(([jobs, ordered]) => {
      const next = watchBatches(seen, jobs, ordered);
      seen = next.seen;
      return next.settled;
    });
    expect(settled.slice(0, 2)).toEqual([[], []]);
    expect(settled[2]).toEqual([{ sessionId: "s1", done: 1, failed: 1, review: 0 }]);
  });

  it("settles two sessions independently", () => {
    const [, firstDone, secondDone] = settle([
      [job("a", "running", "s1"), job("x", "running", "s2")],
      [job("a", "done", "s1"), job("x", "running", "s2")],
      [job("a", "done", "s1"), job("x", "failed", "s2")],
    ]);
    expect(firstDone).toEqual([{ sessionId: "s1", done: 1, failed: 0, review: 0 }]);
    expect(secondDone).toEqual([{ sessionId: "s2", done: 0, failed: 1, review: 0 }]);
  });
});
