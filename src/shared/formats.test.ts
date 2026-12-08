import { describe, expect, it } from "vitest";
import {
  availableFormat,
  castNote,
  formatStarters,
  guidanceForChosenFormat,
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

describe("startersForChosenFormat", () => {
  const skit = formatStarters("dialogue");
  const solo = formatStarters("presenter");
  const free = formatStarters(null);

  it("swaps the starter cast and place when the operator moves to another format", () => {
    expect(
      startersForChosenFormat(skit.characterIds, skit.characterIds, solo.characterIds),
    ).toEqual(solo.characterIds);
    expect(
      startersForChosenFormat(skit.environmentIds, skit.environmentIds, solo.environmentIds),
    ).toEqual(solo.environmentIds);
    expect(startersForChosenFormat([], free.environmentIds, skit.environmentIds)).toEqual(
      skit.environmentIds,
    );
  });

  it("clears untouched starters when the operator goes back to no format", () => {
    expect(
      startersForChosenFormat(skit.characterIds, skit.characterIds, free.characterIds),
    ).toEqual([]);
    expect(
      startersForChosenFormat(skit.environmentIds, skit.environmentIds, free.environmentIds),
    ).toEqual([]);
  });

  it("keeps a cast or place the operator picked", () => {
    expect(startersForChosenFormat(["own"], skit.characterIds, solo.characterIds)).toEqual(["own"]);
    expect(
      startersForChosenFormat([...skit.characterIds, "own"], skit.characterIds, solo.characterIds),
    ).toEqual([...skit.characterIds, "own"]);
    expect(startersForChosenFormat(["own"], free.environmentIds, skit.environmentIds)).toEqual([
      "own",
    ]);
    expect(startersForChosenFormat(["own"], skit.environmentIds, free.environmentIds)).toEqual([
      "own",
    ]);
  });
});

describe("guidanceForChosenFormat", () => {
  const skit = availableFormat("dialogue")?.sample ?? "";
  const story = availableFormat("narrated")?.sample ?? "";

  it("fills an empty box and swaps a sample the operator left as it was", () => {
    expect(guidanceForChosenFormat("", null, "dialogue")).toBe(skit);
    expect(guidanceForChosenFormat(skit, "dialogue", "narrated")).toBe(story);
    expect(guidanceForChosenFormat(skit, "dialogue", null)).toBe("");
  });

  it("never replaces what the operator wrote", () => {
    expect(guidanceForChosenFormat("Trà chiều", null, "dialogue")).toBe("Trà chiều");
    expect(guidanceForChosenFormat(`${skit} Thêm mèo.`, "dialogue", "narrated")).toBe(
      `${skit} Thêm mèo.`,
    );
    expect(guidanceForChosenFormat(story, "dialogue", "presenter")).toBe(story);
  });
});
