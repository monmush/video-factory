import { describe, expect, it } from "vitest";
import { changedSince, withSliceChange } from "./slice-undo";

const guide = { kind: "guide", seriesId: "s1" } as const;
const notes = { kind: "notes", seriesId: null } as const;

describe("undo of a change outside the scripts", () => {
  it("restores what was there before the first of several changes in one turn", () => {
    let list = withSliceChange(undefined, { slice: guide, before: "A", after: "B" });
    list = withSliceChange(list, { slice: guide, before: "B", after: "C" });
    list = withSliceChange(list, { slice: notes, before: [], after: [{ id: "n" }] });
    expect(list).toEqual([
      { slice: guide, before: "A", after: "C" },
      { slice: notes, before: [], after: [{ id: "n" }] },
    ]);
  });

  it("offers nothing to undo when the turn ended where it began", () => {
    const list = withSliceChange(undefined, { slice: guide, before: "A", after: "B" });
    expect(withSliceChange(list, { slice: guide, before: "B", after: "A" })).toEqual([]);
  });

  it("refuses to overwrite a change made after it", () => {
    const entry = { slice: notes, before: [], after: [{ id: "n", text: "x" }] };
    expect(changedSince(entry, [{ id: "n", text: "x" }])).toBe(false);
    expect(
      changedSince(entry, [
        { id: "n", text: "x" },
        { id: "m", text: "y" },
      ]),
    ).toBe(true);
    expect(changedSince({ slice: guide, before: null, after: undefined }, null)).toBe(false);
  });
});
