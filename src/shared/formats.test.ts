import { describe, expect, it } from "vitest";
import { availableFormat, castNote, guidanceWithFormat } from "./formats";

describe("guidanceWithFormat", () => {
  it("puts the recipe in front of the operator's text once", () => {
    const recipe = availableFormat("dialogue")?.recipe ?? "";
    const once = guidanceWithFormat("dialogue", "  Hai mẹ con ở chợ.  ");
    expect(once).toBe(`${recipe}\n\nHai mẹ con ở chợ.`);
    expect(guidanceWithFormat("dialogue", once)).toBe(once);
  });

  it("leaves the text alone for a coming format", () => {
    expect(guidanceWithFormat("animation", "Ba chú mèo.")).toBe("Ba chú mèo.");
    expect(castNote("animation", 0)).toBeNull();
  });
});

describe("castNote", () => {
  it("speaks only when the cast is outside the format's range", () => {
    expect(castNote("dialogue", 1)).not.toBeNull();
    expect(castNote("dialogue", 2)).toBeNull();
    expect(castNote("dialogue", 3)).toBeNull();
    expect(castNote("dialogue", 4)).not.toBeNull();
    expect(castNote("presenter", 1)).toBeNull();
    expect(castNote("presenter", 2)).not.toBeNull();
  });
});
