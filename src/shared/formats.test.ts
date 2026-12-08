import { describe, expect, it } from "vitest";
import { availableFormat, castForChosenFormat, castNote } from "./formats";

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
