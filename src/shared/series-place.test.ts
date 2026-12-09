import { describe, expect, it } from "vitest";
import { plannedJob } from "./job.fixture";
import { placeOfVideo, seriesPlaceId, withPlaceOfOldVideo } from "./series-place";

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

  it("is given once to an old video, from the series, and never overwritten", () => {
    const { placeId: _, ...old } = plannedJob();
    expect(withPlaceOfOldVideo(old, "garden").placeId).toBe("garden");
    expect(withPlaceOfOldVideo({ ...old, placeId: "room" }, "garden").placeId).toBe("room");
    expect(
      withPlaceOfOldVideo({ ...old, useEnvironment: false }, "garden").placeId,
    ).toBeUndefined();
    expect(withPlaceOfOldVideo(old, null)).toBe(old);
  });
});
