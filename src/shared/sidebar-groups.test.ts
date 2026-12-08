import { describe, expect, it } from "vitest";
import { shouldRecordWork, sidebarLists } from "./sidebar-groups";

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString();

const series = (id: string, created: string) => ({ id, createdAt: created });

type Marks = {
  updatedAt?: string;
  lastWorkedAt?: string;
  pinnedAt?: string;
  doneAt?: string;
  archivedAt?: string;
};

const session = (id: string, seriesId: string, created: string, marks: Marks = {}) => ({
  id,
  seriesId,
  createdAt: created,
  updatedAt: marks.updatedAt ?? created,
  ...marks,
});

const lists = (list: ReturnType<typeof series>[], sessions: ReturnType<typeof session>[]) => {
  const { pinned, recent, done } = sidebarLists({ series: list, sessions });
  return {
    pinned: pinned.map((s) => s.id),
    recent: recent.map((r) => (r.kind === "session" ? r.session.id : `series:${r.series.id}`)),
    done: done.map((s) => s.id),
  };
};

describe("sidebarLists", () => {
  it("lists sessions by last work, whenever they were made", () => {
    const sessions = [
      session("older", "a", at(1), { lastWorkedAt: at(8, 14) }),
      session("newer", "a", at(7)),
    ];
    expect(lists([series("a", at(1))], sessions).recent).toEqual(["older", "newer"]);
  });

  it("reads last work from updatedAt for sessions saved before lastWorkedAt existed", () => {
    const sessions = [
      session("touched", "a", at(1), { updatedAt: at(8) }),
      session("untouched", "a", at(5)),
    ];
    expect(lists([series("a", at(1))], sessions).recent).toEqual(["touched", "untouched"]);
  });

  it("takes pinned, done and archived sessions out of the recent list", () => {
    const sessions = [
      session("pinned", "a", at(2), { pinnedAt: at(2) }),
      session("done", "a", at(3), { doneAt: at(4) }),
      session("archived", "a", at(4), { archivedAt: at(5) }),
      session("open", "a", at(1)),
    ];
    expect(lists([series("a", at(1))], sessions)).toEqual({
      pinned: ["pinned"],
      recent: ["open"],
      done: ["archived", "done"],
    });
  });

  it("keeps a series without any session reachable, placed by when it was made", () => {
    const list = [series("a", at(1)), series("empty", at(5))];
    const sessions = [session("s", "a", at(3)), session("t", "a", at(7))];
    expect(lists(list, sessions).recent).toEqual(["t", "series:empty", "s"]);
  });

  it("drops the series row once the series has a session, even a put-away one", () => {
    const list = [series("a", at(1))];
    expect(lists(list, [session("s", "a", at(2), { archivedAt: at(3) })]).recent).toEqual([]);
  });
});

describe("shouldRecordWork", () => {
  const list = [series("a", at(1)), series("b", at(1))];

  it("does not write again while the session is already the latest work", () => {
    const sessions = [
      session("s", "a", at(2), { lastWorkedAt: at(7, 9) }),
      session("t", "b", at(3), { lastWorkedAt: at(7, 8) }),
    ];
    expect(shouldRecordWork({ series: list, sessions }, "s")).toBe(false);
  });

  it("writes when another session was worked on more recently", () => {
    const sessions = [
      session("s", "a", at(2), { lastWorkedAt: at(8, 8) }),
      session("t", "b", at(3), { lastWorkedAt: at(8, 9) }),
    ];
    expect(shouldRecordWork({ series: list, sessions }, "s")).toBe(true);
  });

  it("writes when a series was made after the session was last worked on", () => {
    const sessions = [session("s", "a", at(2), { lastWorkedAt: at(8, 8) })];
    const withNew = [...list, series("c", at(8, 9))];
    expect(shouldRecordWork({ series: withNew, sessions }, "s")).toBe(true);
  });
});
