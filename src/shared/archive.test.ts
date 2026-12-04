import { describe, expect, it } from "vitest";
import { daysUntilPacked, dueForPacking } from "./archive";

const ARCHIVED = "2026-12-01T10:00:00.000Z";
const at = Date.parse(ARCHIVED);
const DAY = 24 * 60 * 60 * 1000;

describe("daysUntilPacked", () => {
  it("is null for a batch that is not archived", () => {
    expect(daysUntilPacked({}, at)).toBeNull();
  });

  it("counts whole days left, rounded up, down to one in the last moment", () => {
    expect(daysUntilPacked({ archivedAt: ARCHIVED }, at)).toBe(14);
    expect(daysUntilPacked({ archivedAt: ARCHIVED }, at + 1)).toBe(14);
    expect(daysUntilPacked({ archivedAt: ARCHIVED }, at + 13 * DAY)).toBe(1);
    expect(daysUntilPacked({ archivedAt: ARCHIVED }, at + 14 * DAY - 1)).toBe(1);
  });

  it("is zero once the fourteen days are over", () => {
    expect(daysUntilPacked({ archivedAt: ARCHIVED }, at + 14 * DAY)).toBe(0);
  });
});

describe("dueForPacking", () => {
  it("is due exactly at fourteen days and not a moment before", () => {
    expect(dueForPacking({ archivedAt: ARCHIVED }, at + 14 * DAY - 1)).toBe(false);
    expect(dueForPacking({ archivedAt: ARCHIVED }, at + 14 * DAY)).toBe(true);
    expect(dueForPacking({}, at + 100 * DAY)).toBe(false);
  });
});
