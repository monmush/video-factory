import { describe, expect, it } from "vitest";
import { enterDelays, planMoves } from "./list-plan";

describe("rows slide when the list changes", () => {
  it("a row added at the top pushes the others down by its height", () => {
    const before = new Map([
      ["a", 0],
      ["b", 48],
      ["c", 96],
    ]);
    const after = new Map([
      ["new", 0],
      ["a", 40],
      ["b", 88],
      ["c", 136],
    ]);
    expect(planMoves(before, after)).toEqual({
      moved: [
        { key: "a", delta: 40 },
        { key: "b", delta: 40 },
        { key: "c", delta: 40 },
      ],
      entered: ["new"],
    });
  });

  it("rows that stayed in place are left alone", () => {
    const layout = new Map([
      ["a", 0],
      ["b", 48],
    ]);
    expect(planMoves(layout, new Map(layout))).toEqual({ moved: [], entered: [] });
  });

  it("a long list still finishes entering quickly", () => {
    const delays = enterDelays(30, 60, 600);
    expect(delays.slice(0, 3)).toEqual([0, 60, 120]);
    expect(Math.max(...delays)).toBe(600);
  });
});
