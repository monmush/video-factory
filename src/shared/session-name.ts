const AUTOMATIC_NAME = /^Video \d{1,2}\/\d{1,2}\/\d{4}(?: · \d+)?$/;

export const sessionDayName = (day: Date) => `Video ${day.toLocaleDateString("vi-VN")}`;

export function automaticSessionName(day: Date, earlierSameDay: number): string {
  const base = sessionDayName(day);
  return earlierSameDay ? `${base} · ${earlierSameDay + 1}` : base;
}

export const isAutomaticSessionName = (name: string) => AUTOMATIC_NAME.test(name);

export function sessionLabel(name: string, scriptTitles: readonly string[]): string {
  if (!isAutomaticSessionName(name)) return name;
  const titles = [...new Set(scriptTitles.map((t) => t.trim()).filter(Boolean))];
  const [first] = titles;
  if (!first) return name;
  return titles.length > 1 ? `${first} +${titles.length - 1}` : first;
}
