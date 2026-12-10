const AUTOMATIC_NAME = /^Video \d{1,2}\/\d{1,2}\/\d{4}(?: · \d+| \(\d+\))?$/;

export const sessionDayName = (day: Date) => `Video ${day.toLocaleDateString("vi-VN")}`;

export function automaticSessionName(day: Date, earlierSameDay: number): string {
  const base = sessionDayName(day);
  return earlierSameDay ? `${base} (${earlierSameDay + 1})` : base;
}

export const isAutomaticSessionName = (name: string) => AUTOMATIC_NAME.test(name);

const firstLine = (text: string | undefined) => text?.trim().split("\n")[0]?.trim() ?? "";

export function sessionLabel(
  session: { name: string; request?: string },
  scriptTitles: readonly string[],
): string {
  if (!isAutomaticSessionName(session.name)) return session.name;
  const titles = [...new Set(scriptTitles.map((t) => t.trim()).filter(Boolean))];
  const [first] = titles;
  if (first) return titles.length > 1 ? `${first} +${titles.length - 1}` : first;
  return firstLine(session.request) || session.name;
}
