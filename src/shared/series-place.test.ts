import { describe, expect, it } from "vitest";
import { withInUsePaid } from "./cost/charges.fixture";
import { finished, plannedJob } from "./job.fixture";
import {
  placeGone,
  placeNeededButGone,
  placeOfVideo,
  seriesPlaceId,
  withPlaceOfOldVideo,
} from "./series-place";
import { heardOf, speechTimeline } from "./speech";
import { applyFix } from "./video-fix";

const photo = { id: "i" } as never;
const ASSETS = [
  { id: "bare", images: [] },
  { id: "room", images: [photo] },
  { id: "garden", images: [photo] },
];

describe("the place a series offers", () => {
  it("is the first listed place that has photos", () => {
    expect(seriesPlaceId({ environmentIds: ["bare", "garden", "room"] }, ASSETS)).toBe("garden");
    expect(seriesPlaceId({ environmentIds: ["bare", "gone"] }, ASSETS)).toBeNull();
  });
});

describe("the place of a video", () => {
  it("is its own place, whatever else is in the library", () => {
    expect(placeOfVideo({ placeId: "garden" }, ASSETS)?.id).toBe("garden");
    expect(placeOfVideo({ placeId: "gone" }, ASSETS)).toBeUndefined();
    expect(placeOfVideo({ placeId: "bare" }, ASSETS)).toBeUndefined();
    expect(placeOfVideo({}, ASSETS)).toBeUndefined();
  });

  it("may still wait for its picture when the place was added for its script", () => {
    expect(placeOfVideo({ placeId: "bare", placePicture: {} }, ASSETS)?.id).toBe("bare");
    expect(placeGone({ useEnvironment: true, placeId: "bare", placePicture: {} }, ASSETS)).toBe(
      false,
    );
    const drawn = { made: true as const };
    expect(placeGone({ useEnvironment: true, placeId: "bare", placePicture: drawn }, ASSETS)).toBe(
      true,
    );
    expect(placeGone({ useEnvironment: true, placeId: "gone", placePicture: {} }, ASSETS)).toBe(
      true,
    );
  });

  it("is given once to an old video, from the series, and never overwritten", () => {
    const { placeId: _, ...old } = plannedJob();
    expect(withPlaceOfOldVideo(old, "garden").placeId).toBe("garden");
    expect(withPlaceOfOldVideo({ ...old, placeId: "room" }, "garden").placeId).toBe("room");
    const placeless = { ...old, useEnvironment: false };
    expect(withPlaceOfOldVideo(placeless, "garden")).toBe(placeless);
  });

  it("stays without a place when the series had none at its first load, even once one is added", () => {
    const { placeId: _, ...old } = plannedJob();
    const firstLoad = withPlaceOfOldVideo(old, null);
    const secondLoad = withPlaceOfOldVideo(firstLoad, "garden");
    expect(secondLoad.placeId).toBeUndefined();
    expect(placeGone(secondLoad, ASSETS)).toBe(true);
  });

  it("is gone when its own place leaves the library, not when the series moves elsewhere", () => {
    expect(placeGone({ useEnvironment: true, placeId: "room" }, ASSETS)).toBe(false);
    expect(placeGone({ useEnvironment: true, placeId: "gone" }, ASSETS)).toBe(true);
    expect(placeGone({ useEnvironment: false }, ASSETS)).toBe(false);
  });
});

describe("a fix on a video whose place is gone", () => {
  const LATER = "2026-11-25T11:00:00.000Z";
  const words = {
    op: "change_words" as const,
    line: 2,
    text: "Dạ cháu cảm ơn, ông pha trà thơm lắm ạ.",
  };
  const withoutRoom = ASSETS.filter((a) => a.id !== "room");

  const done = () => {
    const job = finished();
    const heard = heardOf(job.segments ?? []) ?? [];
    return withInUsePaid({
      ...job,
      dialogueSec: speechTimeline(heard, job.lines.length).dialogueSec,
    });
  };

  it("is refused only when it needs a new still", () => {
    const job = done();
    const still = { op: "redo_still" as const, frame: job.frames[0]?.id as string };
    expect(placeNeededButGone(applyFix(job, [still, words], LATER), withoutRoom)).toBe(true);
    expect(placeNeededButGone(applyFix(job, [words], LATER), withoutRoom)).toBe(false);
    expect(placeNeededButGone(applyFix(job, [still, words], LATER), ASSETS)).toBe(false);
  });
});
