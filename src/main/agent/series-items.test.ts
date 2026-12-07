import { describe, expect, it } from "vitest";
import { withItems } from "./series-items";

const series = {
  name: "Trà chiều",
  characterIds: ["ba", "chau"],
  productIds: ["tra-sen", "tra-lai"],
  environmentIds: ["san"],
};
const item = (id: string, kind: "character" | "product" | "environment") => ({
  id,
  kind,
  name: id,
});

describe("adding and removing library items on a series", () => {
  it("swaps one product in place of another and leaves the other kinds alone", () => {
    expect(withItems(series, [item("tra-gung", "product")], [item("tra-sen", "product")])).toEqual({
      productIds: ["tra-lai", "tra-gung"],
    });
  });

  it("does not add an item the series already has twice", () => {
    expect(withItems(series, [item("ba", "character")], [])).toEqual({
      characterIds: ["ba", "chau"],
    });
  });

  it("refuses to remove an item the series does not have", () => {
    expect(() => withItems(series, [], [item("bep", "environment")])).toThrow(
      "Series Trà chiều không có bep.",
    );
  });
});
