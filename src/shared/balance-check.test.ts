import { describe, expect, it } from "vitest";
import type { ActivityRecord } from "./activity";
import { balanceCheckOf, balanceMismatch, latestBalanceCheck } from "./balance-check";

const period = { startedAt: "2026-12-11T09:00:00.000Z", endedAt: "2026-12-11T09:20:00.000Z" };

describe("a balance check", () => {
  it("is skipped when a reading failed or the balance rose", () => {
    expect(balanceCheckOf({ ...period, beforeUsd: null, afterUsd: 40, recordedUsd: 1 })).toBeNull();
    expect(balanceCheckOf({ ...period, beforeUsd: 50, afterUsd: null, recordedUsd: 1 })).toBeNull();
    expect(balanceCheckOf({ ...period, beforeUsd: 50, afterUsd: 70, recordedUsd: 1 })).toBeNull();
    expect(balanceCheckOf({ ...period, beforeUsd: 50, afterUsd: 48, recordedUsd: 2 })).toEqual({
      ...period,
      beforeUsd: 50,
      afterUsd: 48,
      recordedUsd: 2,
    });
  });

  it("is a mismatch only when the gap is above both 20 cents and a tenth of the drop", () => {
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 49.7, recordedUsd: 0.45 })).toBe(false);
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 49.5, recordedUsd: 0.25 })).toBe(true);
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 40, recordedUsd: 9.1 })).toBe(false);
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 40, recordedUsd: 8.8 })).toBe(true);
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 45, recordedUsd: 2.5 })).toBe(true);
    expect(balanceMismatch({ beforeUsd: 50, afterUsd: 45, recordedUsd: 7.5 })).toBe(true);
  });

  it("read back from the activity log is the one that ended last", () => {
    const record = (endedAt: string, recordedUsd: number): ActivityRecord => ({
      at: endedAt,
      run: "r",
      name: "balance-check",
      beforeUsd: 50,
      afterUsd: 45,
      recordedUsd,
      startedAt: period.startedAt,
      endedAt,
    });
    const records: ActivityRecord[] = [
      record("2026-12-11T10:00:00.000Z", 5),
      { at: "2026-12-11T11:00:00.000Z", run: "r", name: "app-quit" },
      record("2026-12-11T09:30:00.000Z", 1),
    ];
    expect(latestBalanceCheck(records)?.recordedUsd).toBe(5);
    expect(latestBalanceCheck([])).toBeNull();
  });
});
