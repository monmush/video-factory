import type { Series, Session } from "./ipc";

type SeriesItem = Pick<Series, "id" | "createdAt">;
type SessionItem = Pick<
  Session,
  | "id"
  | "seriesId"
  | "createdAt"
  | "updatedAt"
  | "lastWorkedAt"
  | "pinnedAt"
  | "doneAt"
  | "archivedAt"
>;

export type SidebarRow<Se, Ss> = { kind: "session"; session: Ss } | { kind: "series"; series: Se };

const time = (iso: string | undefined) => (iso ? new Date(iso).getTime() : 0);

export const sessionActivity = (
  session: Pick<SessionItem, "createdAt" | "updatedAt" | "lastWorkedAt">,
) => Math.max(time(session.createdAt), time(session.lastWorkedAt ?? session.updatedAt));

const isPutAway = (session: SessionItem) => Boolean(session.doneAt || session.archivedAt);

const putAwayTime = (session: SessionItem) =>
  Math.max(sessionActivity(session), time(session.doneAt), time(session.archivedAt));

const newestFirst = <T>(items: readonly T[], at: (item: T) => number): T[] =>
  [...items].sort((a, b) => at(b) - at(a));

export function sidebarLists<Se extends SeriesItem, Ss extends SessionItem>(input: {
  series: readonly Se[];
  sessions: readonly Ss[];
}): { pinned: Ss[]; recent: SidebarRow<Se, Ss>[]; done: Ss[] } {
  const open = input.sessions.filter((s) => !isPutAway(s));
  const withSessions = new Set(input.sessions.map((s) => s.seriesId));
  const rows: SidebarRow<Se, Ss>[] = [
    ...open.filter((s) => !s.pinnedAt).map((session) => ({ kind: "session" as const, session })),
    ...input.series
      .filter((s) => !withSessions.has(s.id))
      .map((series) => ({ kind: "series" as const, series })),
  ];
  return {
    pinned: newestFirst(
      open.filter((s) => s.pinnedAt),
      sessionActivity,
    ),
    recent: newestFirst(rows, (row) =>
      row.kind === "session" ? sessionActivity(row.session) : time(row.series.createdAt),
    ),
    done: newestFirst(input.sessions.filter(isPutAway), putAwayTime),
  };
}

export function shouldRecordWork(
  ws: { series: readonly SeriesItem[]; sessions: readonly SessionItem[] },
  sessionId: string,
): boolean {
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) return false;
  if (!session.lastWorkedAt) return true;
  const latest = Math.max(
    ...ws.series.map((s) => time(s.createdAt)),
    ...ws.sessions.map(sessionActivity),
  );
  return sessionActivity(session) < latest;
}
