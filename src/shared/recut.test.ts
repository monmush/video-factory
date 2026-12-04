import { describe, expect, it } from "vitest";
import { finished } from "./job.fixture";
import {
  followingSubtitles,
  hasSubtitles,
  needsRecut,
  recutFailed,
  recutFile,
  recutMade,
  recutSkipped,
} from "./recut";
import { applyFix, restorePrevious } from "./video-fix";
import { nextActions, type VideoJob } from "./video-job";

const LATER = "2026-11-25T11:00:00.000Z";

const plain = (job: VideoJob = finished()): VideoJob => ({
  ...job,
  final: "final-plain.mp4",
  subtitles: false,
});

const recutting = (job: VideoJob, wanted: boolean) => followingSubtitles(job, wanted, true);

describe("which videos are cut again for the subtitles setting", () => {
  it("only finished videos whose cut differs from the setting", () => {
    expect(needsRecut(finished(), false)).toBe(true);
    expect(needsRecut(finished(), true)).toBe(false);
    expect(needsRecut(plain(), true)).toBe(true);
    expect(needsRecut(plain(), false)).toBe(false);
  });

  it("leaves videos made the old way, videos still being made and videos already being cut", () => {
    expect(needsRecut({ ...finished(), dubbed: true }, false)).toBe(false);
    expect(needsRecut({ ...finished(), status: "running" }, false)).toBe(false);
    expect(needsRecut({ ...finished(), final: undefined, status: "waiting" }, false)).toBe(false);
    expect(needsRecut(recutting(finished(), false), true)).toBe(false);
  });

  it("does not cut a video whose clips are gone", () => {
    expect(followingSubtitles(finished(), false, false).recut).toBeUndefined();
  });

  it("does not cut a video that was packed after its batch was archived", () => {
    const packed = { ...finished(), packedAt: LATER };
    expect(needsRecut(packed, false)).toBe(false);
    expect(followingSubtitles(packed, false, true).recut).toBeUndefined();
  });

  it("a video waiting to be cut again stays done and is cut by the runner", () => {
    const job = recutting(finished(), false);
    expect(job).toMatchObject({ status: "done", recut: true, final: "final.mp4" });
    expect(nextActions(job, new Set())).toEqual([{ kind: "recut" }]);
    expect(nextActions(job, new Set(["recut"]))).toEqual([]);
  });
});

describe("cutting again", () => {
  it("swaps in the new cut without a previous version, a new revision or a cost", () => {
    const job = recutting(finished(), false);
    const made = recutMade(job, "final.mp4", {
      final: "final-plain.mp4",
      finalSec: 8,
      subtitles: false,
    });
    expect(made).toMatchObject({ status: "done", final: "final-plain.mp4", finalSec: 8 });
    expect(hasSubtitles(made)).toBe(false);
    expect(made.recut).toBeUndefined();
    expect(made.previous).toBe(job.previous);
    expect(made.rev).toBe(job.rev);
    expect(made.shots).toBe(job.shots);
    expect(made.charges).toBe(job.charges);
  });

  it("a failure keeps the old video playable and says so", () => {
    const failed = recutFailed(recutting(finished(), false), "final.mp4", "boom");
    expect(failed).toMatchObject({ status: "done", final: "final.mp4", recutError: "boom" });
    expect(hasSubtitles(failed)).toBe(true);
    expect(failed.recut).toBeUndefined();
    expect(followingSubtitles(failed, true, true).recutError).toBeUndefined();
  });

  it("a cut that finishes after a fix or a restore is dropped", () => {
    const job = recutting(finished(), false);
    const fixed = applyFix(job, [{ op: "redo_shot", shot: 1 }], LATER);
    expect(fixed.recut).toBeUndefined();
    const made = { final: "final-plain.mp4", finalSec: 8, subtitles: false };
    expect(recutMade(fixed, "final.mp4", made)).toBe(fixed);
    expect(recutFailed(fixed, "final.mp4", "boom")).toBe(fixed);
    expect(recutMade({ ...job, final: "final-r2.mp4" }, "final.mp4", made).final).toBe(
      "final-r2.mp4",
    );
  });

  it("a setting switched back before the cut starts leaves the video as it was", () => {
    const skipped = recutSkipped(recutting(finished(), false), "final.mp4");
    expect(skipped).toMatchObject({ status: "done", final: "final.mp4" });
    expect(skipped.recut).toBeUndefined();
  });

  it("a restored version brings back its own subtitles state", () => {
    const first = plain(finished());
    const fixing = applyFix(first, [{ op: "redo_shot", shot: 1 }], LATER);
    const second = { ...finished(fixing), final: "final-r1.mp4", cutRev: 1 };
    expect(hasSubtitles(second)).toBe(true);
    const back = restorePrevious(second, LATER);
    expect([back.final, hasSubtitles(back)]).toEqual(["final-plain.mp4", false]);
    expect(hasSubtitles(back.previous ?? {})).toBe(true);
  });
});

describe("the file of a cut made again", () => {
  it("never reuses the playing file and comes back to the original name", () => {
    expect(recutFile("final-r2.mp4", false)).toBe("final-r2-plain.mp4");
    expect(recutFile("final-r2-plain.mp4", true)).toBe("final-r2.mp4");
    expect(recutFile("final.mp4", false)).not.toBe("final.mp4");
  });
});
