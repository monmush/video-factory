import { describe, expect, it } from "vitest";
import { plannedJob } from "./job.fixture";
import {
  frameInventory,
  frameOfScene,
  pictureState,
  scenesText,
  sharesEarlierPicture,
  treatmentOf,
} from "./staging-facts";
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
  it("gives a shared picture to the first scene and tells the later ones whose it is", () => {
    const inventory = frameInventory(plannedJob());
    const an = frameOfScene(inventory, 4);
    expect(an?.frame.id).toBe("kf:an");
    expect(an?.scenes).toEqual([0, 4]);
    expect(an && sharesEarlierPicture(an, 0)).toBeNull();
    expect(an && sharesEarlierPicture(an, 4)).toBe(0);
  });

  it("shows a picture no scene uses as a reference of the scenes made from it", () => {
    const job = withoutTheWide(plannedJob());
    const inventory = frameInventory(job);
    expect(inventory.some((u) => u.frame.id === "kf:master")).toBe(false);
    expect(frameOfScene(inventory, 2)?.references.map((f) => f.id)).toEqual(["kf:master"]);
    expect(frameOfScene(frameInventory(plannedJob()), 2)?.references).toEqual([]);
  });

  it("marks a picture taken from material as reused until the operator asks for a new one", () => {
    const an = plannedJob().frames.find((f) => f.id === "kf:an") as VideoJob["frames"][number];
    expect(pictureState(an)).toBe("new");
    expect(pictureState({ ...an, materialFile: "an.png" })).toBe("reused");
    expect(pictureState({ ...an, materialFile: "an.png", fresh: true })).toBe("new");
    expect(pictureState({ ...an, materialFile: "an.png", file: "an-made.png" })).toBe("made");
  });
});

describe("naming scenes", () => {
  it("joins two scenes and spans a longer run", () => {
    expect(scenesText([2, 1])).toBe("2 và 3");
    expect(scenesText([1, 2, 3, 4])).toBe("2 đến 5");
    expect(scenesText([1, 2, 7])).toBe("2, 3 và 8");
  });
});
