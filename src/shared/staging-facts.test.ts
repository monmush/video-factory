import { describe, expect, it } from "vitest";
import { stepEstimates } from "./cost/estimate";
import { plannedJob } from "./job.fixture";
import { segmentAskedSec, shotAskedSec } from "./model-requests";
import { frameInventory, scenesText, stagingFacts, treatmentOf } from "./staging-facts";
import type { VideoJob } from "./video-job";

const WIDE = 1;

const withoutTheWide = (job: VideoJob): VideoJob => ({
  ...job,
  shots: job.shots.map((s) => (s.index === WIDE ? { ...s, keyframe: "an" } : s)),
});

describe("what the viewer sees", () => {
  it("names the scene's route and shows a fallen-back motion as a still", () => {
    const job = plannedJob();
    expect(job.shots.map(treatmentOf)).toEqual(["Nói", "Chuyển động", "Nói", "Ảnh tĩnh", "Nói"]);
    expect(treatmentOf({ ...(job.shots[WIDE] as VideoJob["shots"][number]), fallback: true })).toBe(
      "Ảnh tĩnh",
    );
  });

  it("stays unknown for a plan made before routes existed", () => {
    const { route: _, ...old } = plannedJob().shots[0] as VideoJob["shots"][number];
    expect(treatmentOf(old)).toBeNull();
  });
});

describe("pictures", () => {
  it("counts a picture shared by scenes once and numbers it by first use", () => {
    const job = plannedJob();
    const inventory = frameInventory(job);
    const an = inventory.find((u) => u.frame.id === "kf:an");
    expect(an?.scenes).toEqual([0, 4]);
    expect(an?.number).toBe(1);
    expect(stagingFacts(job)?.onScreen).toBe(4);
  });

  it("lists a reference picture no scene shows and still counts it as a new picture", () => {
    const job = withoutTheWide(plannedJob());
    const master = frameInventory(job).find((u) => u.frame.id === "kf:master");
    expect(master?.number).toBeNull();
    expect(master?.toMake).toBe(true);
    expect(master?.feeds.length).toBeGreaterThan(0);
    const facts = stagingFacts(job);
    expect(facts?.onScreen).toBe(3);
    expect(facts?.newPictures).toBe(
      stepEstimates(job).filter((s) => s.key.startsWith("frame:") && s.usd).length,
    );
  });

  it("does not count a picture taken from material as new", () => {
    const job = plannedJob();
    const reused: VideoJob = {
      ...job,
      frames: job.frames.map((f) => (f.id === "kf:an" ? { ...f, materialFile: "an.png" } : f)),
    };
    expect(stagingFacts(reused)?.newPictures).toBe((stagingFacts(job)?.newPictures ?? 0) - 1);
    const madeAfresh: VideoJob = {
      ...reused,
      frames: reused.frames.map((f) => (f.id === "kf:an" ? { ...f, fresh: true } : f)),
    };
    expect(stagingFacts(madeAfresh)?.newPictures).toBe(stagingFacts(job)?.newPictures);
  });
});

describe("seconds to generate", () => {
  it("counts each paid speaking segment once at the length the model is asked for", () => {
    const job = plannedJob();
    const asked = (job.segments ?? []).map((s) => segmentAskedSec(job, s) ?? 0);
    expect(stagingFacts(job)?.speakingSec).toBe(asked.reduce((n, s) => n + s, 0));
    const wide = job.shots[WIDE] as VideoJob["shots"][number];
    expect(stagingFacts(job)?.movingSec).toBe(shotAskedSec(job, wide));
  });

  it("leaves out a moving scene that replays a clip from material", () => {
    const job = plannedJob();
    const replayed: VideoJob = {
      ...job,
      shots: job.shots.map((s) =>
        s.index === WIDE ? { ...s, materialClip: { id: "c", file: "c.mp4", seconds: 4 } } : s,
      ),
    };
    expect(stagingFacts(replayed)?.movingSec).toBe(0);
  });

  it("has no facts while the plan is being made", () => {
    expect(stagingFacts({ ...plannedJob(), planning: true })).toBeNull();
  });
});

describe("naming scenes", () => {
  it("joins two scenes and spans a longer run", () => {
    expect(scenesText([2, 1])).toBe("2 và 3");
    expect(scenesText([1, 2, 3, 4])).toBe("2 đến 5");
    expect(scenesText([1, 2, 7])).toBe("2, 3 và 8");
  });
});
