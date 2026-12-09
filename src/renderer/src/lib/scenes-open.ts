const STORAGE_KEY = "hyan:scenes-open";
const REMEMBERED = 200;

function readOpen(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export const scenesOpen = (scriptId: string) => readOpen().includes(scriptId);

export function rememberScenesOpen(scriptId: string, open: boolean) {
  const others = readOpen().filter((id) => id !== scriptId);
  const next = open ? [...others, scriptId].slice(-REMEMBERED) : others;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
}
