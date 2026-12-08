import { describe, expect, it } from "vitest";
import { castNote } from "./formats";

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
