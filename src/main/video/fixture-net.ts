import { providerMode } from "../providers";

let offlineUntil: number | null = null;

export function fixtureNetwork(): void {
  if (providerMode() !== "fixture") return;
  const seconds = Number(process.env.HYAN_FIXTURE_OFFLINE);
  if (!(seconds > 0)) return;
  offlineUntil ??= Date.now() + seconds * 1000;
  if (Date.now() < offlineUntil) {
    throw new TypeError("fetch failed", {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND fixture.invalid"), {
        code: "ENOTFOUND",
      }),
    });
  }
}

export function fixtureTimesForShot(variable: string, shotNumber: number): number {
  for (const part of (process.env[variable] ?? "").split(",")) {
    const [n, times] = part.trim().split("x");
    if (Number(n) === shotNumber) return Number(times ?? 1) || 1;
  }
  return 0;
}

export const fixtureRefusedWords = (): string[] =>
  (process.env.HYAN_FIXTURE_REFUSE_WORDS ?? "")
    .split(",")
    .map((w) => w.trim().toLocaleLowerCase("vi"))
    .filter(Boolean);

export const FIXTURE_REFUSAL = "content_policy_violation: the input was flagged (fixture)";

export const fixtureRefuses = (text: string) =>
  fixtureRefusedWords().some((word) => text.toLocaleLowerCase("vi").includes(word));
