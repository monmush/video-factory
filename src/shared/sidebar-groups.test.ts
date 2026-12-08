import { describe, expect, it } from "vitest";
import { shouldRecordWork, sidebarGroups } from "./sidebar-groups";

const NOW = new Date(2026, 11, 8, 15, 48);
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();

const series = (
  id: string,
  created: string,
  extra: { pinnedAt?: string; doneAt?: string } = {},
) => ({
  id,
  createdAt: created,
  ...extra,
});

const session = (
  id: string,
  seriesId: string,
  created: string,
  extra: { updatedAt?: string; lastWorkedAt?: string } = {},
) => ({ id, seriesId, createdAt: created, updatedAt: extra.updatedAt ?? created, ...extra });

const groups = (
  list: ReturnType<typeof series>[],
  sessions: ReturnType<typeof session>[] = [],
  making: string[] = [],
) =>
  sidebarGroups({ series: list, sessions, making: new Set(making), now: NOW }).map((g) => [
    g.key,
    g.series.map((s) => s.id),
  ]);

describe("sidebarGroups", () => {
  it("puts the series worked on most recently first, whenever the series was made", () => {
    const list = [series("old", at(8, 8)), series("new", at(8, 9))];
    const sessions = [session("a", "old", at(8, 8), { lastWorkedAt: at(8, 14) })];
    expect(groups(list, sessions)).toEqual([["today", ["old", "new"]]]);
  });

  it("splits by local calendar day, not by 24 hours", () => {
    const list = [
      series("lateYesterday", new Date(2026, 11, 7, 23, 59).toISOString()),
      series("earlyToday", new Date(2026, 11, 8, 0, 1).toISOString()),
      series("sevenDays", at(1, 9)),
      series("eightDays", new Date(2026, 10, 30, 23).toISOString()),
    ];
    expect(groups(list)).toEqual([
      ["today", ["earlyToday"]],
      ["week", ["lateYesterday", "sevenDays"]],
      ["older", ["eightDays"]],
    ]);
  });

  it("moves a done series out of the time groups to the end", () => {
    const list = [series("done", at(8), { doneAt: at(8, 11) }), series("open", at(2))];
    expect(groups(list)).toEqual([
      ["week", ["open"]],
      ["done", ["done"]],
    ]);
  });

  it("shows a done series under Đang làm while one of its videos is being made", () => {
    const list = [series("done", at(1), { doneAt: at(2) })];
    expect(groups(list, [], ["done"])).toEqual([["making", ["done"]]]);
  });

  it("keeps a pinned series under Đã ghim while one of its videos is being made", () => {
    const list = [series("pinned", at(1), { pinnedAt: at(1) }), series("busy", at(8))];
    expect(groups(list, [], ["pinned", "busy"])).toEqual([
      ["pinned", ["pinned"]],
      ["making", ["busy"]],
    ]);
  });

  it("reads activity from updatedAt for sessions saved before lastWorkedAt existed", () => {
    const list = [series("a", at(1)), series("b", at(2))];
    const sessions = [session("s", "a", at(1), { updatedAt: at(8) })];
    expect(groups(list, sessions)).toEqual([
      ["today", ["a"]],
      ["week", ["b"]],
    ]);
  });
});

describe("shouldRecordWork", () => {
  const list = [series("a", at(1)), series("b", at(1))];

  it("does not write again while the session is already the latest work today", () => {
    const sessions = [
      session("s", "a", at(2), { lastWorkedAt: at(8, 9) }),
      session("t", "b", at(3), { lastWorkedAt: at(8, 8) }),
    ];
    expect(shouldRecordWork({ series: list, sessions }, "s", NOW)).toBe(false);
  });

  it("writes when another session was worked on more recently", () => {
    const sessions = [
      session("s", "a", at(2), { lastWorkedAt: at(8, 8) }),
      session("t", "b", at(3), { lastWorkedAt: at(8, 9) }),
    ];
    expect(shouldRecordWork({ series: list, sessions }, "s", NOW)).toBe(true);
  });

  it("writes when a series was made after the session was last worked on", () => {
    const sessions = [session("s", "a", at(2), { lastWorkedAt: at(8, 8) })];
    const withNew = [...list, series("c", at(8, 9))];
    expect(shouldRecordWork({ series: withNew, sessions }, "s", NOW)).toBe(true);
  });

  it("writes on the first work of a new day", () => {
    const sessions = [session("s", "a", at(2), { lastWorkedAt: at(7, 22) })];
    expect(shouldRecordWork({ series: list, sessions }, "s", NOW)).toBe(true);
  });
});
