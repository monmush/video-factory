import { describe, expect, it } from "vitest";
import { groupAsks, StagingWaits } from "./staging-waits";

describe("a dàn dựng asked while another is still settling", () => {
  it("is kept until the earlier one settles, then runs once", () => {
    const waits = new StagingWaits();
    waits.ask("s|1", { again: false, outside: false });
    expect(waits.take("s|1")).toEqual({ again: false, outside: false });
    expect(waits.take("s|1")).toBeNull();
  });

  it("runs as the operator's own work when the operator asked too", () => {
    const waits = new StagingWaits();
    waits.ask("s|1", { again: true, outside: false });
    waits.ask("s|1", { again: false, outside: true });
    expect(waits.take("s|1")).toEqual({ again: true, outside: false });
  });

  it("stays outside work only when every request came from outside", () => {
    const waits = new StagingWaits();
    waits.ask("s|1", { again: false, outside: true });
    waits.ask("s|1", { again: false, outside: true });
    expect(waits.take("s|1")).toEqual({ again: false, outside: true });
  });

  it("never lets work an outside agent asked for run as the operator's own", () => {
    const groups = groupAsks([
      ["a", { again: false, outside: true }],
      ["b", { again: false, outside: false }],
      ["c", { again: false, outside: true }],
    ]);
    expect(groups).toEqual([
      { ids: ["a", "c"], ask: { again: false, outside: true } },
      { ids: ["b"], ask: { again: false, outside: false } },
    ]);
  });
});
