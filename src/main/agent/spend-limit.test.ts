import { describe, expect, it } from "vitest";
import { type DaySpent, spendLimit } from "./spend-limit";

function limitAt(clock: { ms: number }, limitUsd = 10) {
  let saved: DaySpent | null = null;
  const limit = spendLimit({
    limitUsd: () => limitUsd,
    now: () => new Date(clock.ms),
    store: {
      load: () => saved,
      save: async (spent) => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        saved = spent;
      },
    },
  });
  return { limit, saved: () => saved };
}

describe("the daily agent spending limit", () => {
  it("lets only one of two reservations through when together they pass the limit", async () => {
    const { limit, saved } = limitAt({ ms: new Date(2026, 11, 7, 10).getTime() });
    const results = await Promise.all([limit.reserve(6), limit.reserve(6)]);
    expect(results.filter((r) => typeof r === "string")).toHaveLength(1);
    expect(saved()?.usd).toBe(6);
  });

  it("gives nothing back to the next day for work reserved the day before", async () => {
    const clock = { ms: new Date(2026, 11, 7, 23, 59).getTime() };
    const { limit } = limitAt(clock);
    const yesterday = await limit.reserve(6);
    clock.ms = new Date(2026, 11, 8, 0, 1).getTime();
    await limit.reserve(4);
    if (typeof yesterday === "string") throw new Error(yesterday);
    await limit.release(yesterday);
    expect(limit.state()).toMatchObject({ spent: 4, left: 6 });
  });
});
