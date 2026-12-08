import type { Series, Session } from "./ipc";

export type SidebarGroupKey = "pinned" | "making" | "today" | "week" | "older" | "done";

type SeriesItem = Pick<Series, "id" | "createdAt" | "pinnedAt" | "doneAt">;
type SessionItem = Pick<Session, "id" | "seriesId" | "createdAt" | "updatedAt" | "lastWorkedAt">;

const DAYS_IN_WEEK_GROUP = 7;
const DAY_MS = 86_400_000;

const time = (iso: string) => new Date(iso).getTime();

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);

const daysBefore = (now: Date, at: number) =>
  Math.round((startOfDay(now.getTime()) - startOfDay(at)) / DAY_MS);

export const sessionActivity = (session: SessionItem) =>
  Math.max(time(session.createdAt), time(session.lastWorkedAt ?? session.updatedAt));

export function seriesActivity(series: SeriesItem, sessions: readonly SessionItem[]): number {
  return sessions
    .filter((s) => s.seriesId === series.id)
    .reduce((latest, s) => Math.max(latest, sessionActivity(s)), time(series.createdAt));
}

function timeGroup(now: Date, activity: number): SidebarGroupKey {
  const days = daysBefore(now, activity);
  if (days <= 0) return "today";
  if (days <= DAYS_IN_WEEK_GROUP) return "week";
  return "older";
}

const GROUP_ORDER: readonly SidebarGroupKey[] = [
  "pinned",
  "making",
  "today",
  "week",
  "older",
  "done",
];

export function sidebarGroups<S extends SeriesItem>(input: {
  series: readonly S[];
  sessions: readonly SessionItem[];
  making: ReadonlySet<string>;
  now: Date;
}): { key: SidebarGroupKey; series: S[] }[] {
  const activity = new Map(input.series.map((s) => [s.id, seriesActivity(s, input.sessions)]));
  const newestFirst = [...input.series].sort(
    (a, b) => (activity.get(b.id) ?? 0) - (activity.get(a.id) ?? 0),
  );
  const groupOf = (s: S): SidebarGroupKey => {
    const making = input.making.has(s.id);
    if (s.doneAt) return making ? "making" : "done";
    if (s.pinnedAt) return "pinned";
    if (making) return "making";
    return timeGroup(input.now, activity.get(s.id) ?? 0);
  };
  return GROUP_ORDER.map((key) => ({
    key,
    series: newestFirst.filter((s) => groupOf(s) === key),
  })).filter((g) => g.series.length > 0);
}

export function shouldRecordWork(
  ws: { series: readonly SeriesItem[]; sessions: readonly SessionItem[] },
  sessionId: string,
  now: Date,
): boolean {
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) return false;
  if (!session.lastWorkedAt) return true;
  if (daysBefore(now, time(session.lastWorkedAt)) > 0) return true;
  const latest = Math.max(
    ...ws.series.map((s) => time(s.createdAt)),
    ...ws.sessions.map(sessionActivity),
  );
  return sessionActivity(session) < latest;
}
