import { describe, expect, it } from "vitest";
import { availableFormat, castForChosenFormat, castNote, guidanceForChosenFormat } from "./formats";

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

describe("castForChosenFormat", () => {
  const skit = availableFormat("dialogue")?.starterCast ?? [];
  const solo = availableFormat("presenter")?.starterCast ?? [];

  it("swaps the starter cast when the operator moves to another format", () => {
    expect(castForChosenFormat(skit, "dialogue", solo)).toEqual(solo);
    expect(castForChosenFormat([], null, skit)).toEqual(skit);
  });

  it("keeps a cast the operator picked", () => {
    expect(castForChosenFormat(["own"], "dialogue", solo)).toEqual(["own"]);
    expect(castForChosenFormat([...skit, "own"], "dialogue", solo)).toEqual([...skit, "own"]);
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
