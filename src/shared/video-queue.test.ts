import { describe, expect, it } from "vitest";
import { plannedJob, withStills } from "./job.fixture";
import {
  actionKey,
  type JobAction,
  type JobStatus,
  madeByProvider,
  type VideoJob,
} from "./video-job";
import { pollEveryMs, requestsInFlight, videoToStart, withinBudget } from "./video-queue";

const EARLY = "2026-11-25T10:00:00.000Z";
const LATE = "2026-11-25T10:05:00.000Z";

const video = (scriptId: string, status: JobStatus, queuedAt = EARLY): VideoJob => ({
  ...plannedJob(),
  scriptId,
  status,
  queuedAt,
});

const planned = (job: VideoJob, action: JobAction) => ({
  job,
  action,
  busyKey: `${job.scriptId}|${actionKey(action)}`,
});

const picture = (job: VideoJob, frame: string) => planned(job, { kind: "frame", frame });

const poll = (job: VideoJob, index: number) => planned(job, { kind: "poll-shot", index });

const taken = (count: number) => new Set(Array.from({ length: count }, (_, i) => `other|${i}`));

const pictured = (scriptId: string) => withStills(video(scriptId, "running"));

const waiting = () => video("next", "waiting", LATE);

const roomy = { held: 0, freeSlots: 5 };

describe("withinBudget", () => {
  it("gives the earlier video the slots and holds the later one, whatever the order planned", () => {
    const early = video("early", "running", EARLY);
    const late = video("late", "running", LATE);
    const pass = withinBudget(
      [picture(late, "a"), picture(early, "a"), picture(early, "b")],
      taken(0),
      2,
    );
    expect(pass.granted.map((p) => p.job.scriptId)).toEqual(["early", "early"]);
    expect(pass.held).toBe(1);
  });

  it("grants no more sends than the slots left after requests in flight", () => {
    const job = video("a", "running");
    const pass = withinBudget(
      [picture(job, "a"), picture(job, "b"), picture(job, "c")],
      taken(2),
      4,
    );
    expect(pass.granted).toHaveLength(2);
    expect(pass.held).toBe(1);
    expect(pass.freeSlots).toBe(0);
  });

  it("never holds an action that sends nothing", () => {
    const job = video("a", "running");
    const pass = withinBudget([picture(job, "a"), poll(job, 1), poll(job, 2)], taken(4), 4);
    expect(pass.granted.map((p) => p.action.kind)).toEqual(["poll-shot", "poll-shot"]);
    expect(pass.held).toBe(1);
  });

  it("lets a send that already holds its place go again when every place is taken", () => {
    const job = video("a", "running");
    const interrupted = picture(job, "a");
    const pass = withinBudget([interrupted, picture(job, "b")], new Set([interrupted.busyKey]), 1);
    expect(pass.granted).toEqual([interrupted]);
    expect(pass.held).toBe(1);
  });

  it("never holds a shot the Mac renders itself", () => {
    const job = video("a", "running");
    const local = job.shots.findIndex((s) => !madeByProvider(s));
    const provider = job.shots.findIndex(madeByProvider);
    const pass = withinBudget(
      [
        planned(job, { kind: "submit-shot", index: local }),
        planned(job, { kind: "submit-shot", index: provider }),
      ],
      taken(1),
      1,
    );
    expect(pass.granted.map((p) => p.action)).toEqual([{ kind: "submit-shot", index: local }]);
  });
});

describe("requestsInFlight", () => {
  it("counts a request being sent and one awaiting its result, but not a finished one", () => {
    const job = video("a", "running");
    job.shots = job.shots.map((s, i) =>
      i === 0
        ? { ...s, state: "rendering" as const, requestId: "r0" }
        : i === 1
          ? { ...s, sending: "1" }
          : i === 2
            ? { ...s, state: "done" as const, requestId: "r2", clip: "c.mp4" }
            : s,
    );
    expect(requestsInFlight({ ...job, status: "stopped" })).toHaveLength(2);
  });
});

describe("videoToStart", () => {
  it("starts the earliest waiting video when there is room", () => {
    const later = video("later", "waiting", LATE);
    const earlier = video("earlier", "waiting", EARLY);
    expect(videoToStart([later, earlier], roomy, 20)?.scriptId).toBe("earlier");
  });

  it("starts the next once every running video has asked for its pictures", () => {
    expect(videoToStart([pictured("r"), waiting()], roomy, 20)?.scriptId).toBe("next");
  });

  it("waits while a send was held back this pass", () => {
    expect(videoToStart([pictured("r"), waiting()], { held: 1, freeSlots: 0 }, 20)).toBeNull();
  });

  it("waits while no slot is free", () => {
    expect(videoToStart([pictured("r"), waiting()], { held: 0, freeSlots: 0 }, 20)).toBeNull();
  });

  it("starts nothing more once the number of videos for the budget runs", () => {
    const running = [pictured("r0"), pictured("r1")];
    expect(videoToStart([...running, waiting()], roomy, 10)).toBeNull();
    expect(videoToStart([...running, waiting()], roomy, 15)?.scriptId).toBe("next");
  });

  it("waits while a running video has not yet asked for all its pictures", () => {
    const unplanned = { ...video("r", "running"), plan: undefined };
    const unasked = video("r", "running");
    expect(videoToStart([unplanned, waiting()], roomy, 20)).toBeNull();
    expect(videoToStart([unasked, waiting()], roomy, 20)).toBeNull();
  });

  it("is never held back by a video that is not running", () => {
    const others = (["done", "failed", "review", "stopped"] as const).map((s) => video(s, s));
    expect(videoToStart([...others, waiting()], roomy, 20)?.scriptId).toBe("next");
  });
});

describe("pollEveryMs", () => {
  it("keeps all status checks together under five a second", () => {
    for (const inFlight of [1, 10, 40, 120]) {
      expect(inFlight / (pollEveryMs(5000, inFlight) / 1000)).toBeLessThanOrEqual(5);
    }
  });
});
