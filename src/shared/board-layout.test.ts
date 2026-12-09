import { describe, expect, it } from "vitest";
import { layoutFor } from "./board-layout";

describe("how a session's videos are shown", () => {
  it("opens a batch of more than six as a list and a few as cards until a view is chosen", () => {
    expect(layoutFor(7, null)).toBe("list");
    expect(layoutFor(6, null)).toBe("gallery");
  });

  it("follows the view last chosen, and the session's own choice before that", () => {
    expect(layoutFor(13, "gallery")).toBe("gallery");
    expect(layoutFor(2, "list")).toBe("list");
    expect(layoutFor(13, "gallery", "list")).toBe("list");
  });
});
