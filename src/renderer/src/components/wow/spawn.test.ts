import { describe, expect, it } from "vitest";
import { nextSpawnAt } from "./spawn";

describe("agents leave the island one after another", () => {
  it("spaces out agents that start together and lets a lone agent go at once", () => {
    const first = nextSpawnAt(Number.NEGATIVE_INFINITY, 1000);
    const second = nextSpawnAt(first, 1000);
    const third = nextSpawnAt(second, 1000);
    expect([first, second, third]).toEqual([1000, 1110, 1220]);
    expect(nextSpawnAt(third, 5000)).toBe(5000);
  });
});
