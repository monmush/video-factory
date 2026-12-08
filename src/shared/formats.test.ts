import { describe, expect, it } from "vitest";
import {
  availableFormat,
  byHandAfterPicking,
  castNote,
  formatStarters,
  guidanceForChosenFormat,
  latestChoiceOnly,
  NOTHING_BY_HAND,
  pictureNeeded,
  startersForChosenFormat,
} from "./formats";

describe("castNote", () => {
  it("speaks only when the cast is outside the format's range", () => {
    expect(castNote("dialogue", 1)).not.toBeNull();
    expect(castNote("dialogue", 2)).toBeNull();
    expect(castNote("dialogue", 3)).toBeNull();
    expect(castNote("dialogue", 4)).not.toBeNull();
    expect(castNote("presenter", 1)).toBeNull();
    expect(castNote("presenter", 2)).not.toBeNull();
    expect(castNote("animation", 0)).toBeNull();
  });
});

describe("starters and sample filled for a chosen format", () => {
  const skit = formatStarters("dialogue");
  const solo = formatStarters("presenter");
  const free = formatStarters(null);

  it("swaps what was filled automatically when the operator moves to another format", () => {
    expect(startersForChosenFormat(skit.characterIds, false, solo.characterIds)).toEqual(
      solo.characterIds,
    );
    expect(startersForChosenFormat(skit.environmentIds, false, solo.environmentIds)).toEqual(
      solo.environmentIds,
    );
    expect(startersForChosenFormat(skit.characterIds, false, free.characterIds)).toEqual([]);
  });

  it("keeps a pick made by hand even when it equals another format's starters", () => {
    const linh = formatStarters("presenter").characterIds;
    expect(startersForChosenFormat(linh, true, formatStarters("narrated").characterIds)).toEqual(
      linh,
    );
    expect(startersForChosenFormat([], true, skit.characterIds)).toEqual([]);
  });

  it("marks a field picked by hand once the operator changes it, clearing included", () => {
    const before = { characterIds: ["a"], environmentIds: ["p"] };
    expect(byHandAfterPicking(NOTHING_BY_HAND, before, before)).toEqual(NOTHING_BY_HAND);
    expect(
      byHandAfterPicking(NOTHING_BY_HAND, before, { characterIds: [], environmentIds: ["p"] }),
    ).toEqual({ ...NOTHING_BY_HAND, cast: true });
    expect(
      byHandAfterPicking(NOTHING_BY_HAND, before, { characterIds: ["a"], environmentIds: [] }),
    ).toEqual({ ...NOTHING_BY_HAND, place: true });
    expect(byHandAfterPicking({ ...NOTHING_BY_HAND, cast: true }, before, before).cast).toBe(true);
  });

  it("fills the description with the format's sample until the operator writes in it", () => {
    const skitSample = availableFormat("dialogue")?.sample ?? "";
    const story = availableFormat("narrated")?.sample ?? "";
    expect(guidanceForChosenFormat("", false, "dialogue")).toBe(skitSample);
    expect(guidanceForChosenFormat(skitSample, false, "narrated")).toBe(story);
    expect(guidanceForChosenFormat(skitSample, false, null)).toBe("");
    expect(guidanceForChosenFormat(story, true, "presenter")).toBe(story);
    expect(guidanceForChosenFormat("", true, "dialogue")).toBe("");
  });

  it("lets only the latest format choice fill the fields", () => {
    const choices = latestChoiceOnly();
    const first = choices.choose();
    expect(first()).toBe(true);
    const second = choices.choose();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });
});

describe("pictureNeeded", () => {
  it("asks no picture of a speaker who is never seen, but always of a product", () => {
    expect(pictureNeeded("character", "narrated")).toBe(false);
    expect(pictureNeeded("character", "faceless")).toBe(false);
    expect(pictureNeeded("character", "dialogue")).toBe(true);
    expect(pictureNeeded("character", undefined)).toBe(true);
    expect(pictureNeeded("product", "faceless")).toBe(true);
  });
});
