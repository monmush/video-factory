import { readdir, readFile, rm } from "node:fs/promises";
import type { SubmitAttempt } from "../shared/submit-attempt";
import { dataFile, writeJsonAtomic } from "./paths";
import { childPath } from "./safe-path";

const ATTEMPTS = "attempts";
const ATTEMPT_KEPT_MS = 24 * 60 * 60_000;
const SUFFIX = ".json";

const attemptsDir = () => dataFile(ATTEMPTS);
const attemptFile = (id: string) => childPath(attemptsDir(), `${id}${SUFFIX}`);

export async function openAttempt(attempt: SubmitAttempt): Promise<void> {
  await writeJsonAtomic(attemptFile(attempt.attempt), attempt);
}

export async function closeAttempt(id: string): Promise<void> {
  await rm(attemptFile(id), { force: true });
}

export async function readAttempt(id: string): Promise<SubmitAttempt | null> {
  try {
    return JSON.parse(await readFile(attemptFile(id), "utf8")) as SubmitAttempt;
  } catch {
    return null;
  }
}

export async function openAttemptIds(): Promise<Set<string>> {
  const names = await readdir(attemptsDir()).catch(() => [] as string[]);
  return new Set(names.filter((n) => n.endsWith(SUFFIX)).map((n) => n.slice(0, -SUFFIX.length)));
}

export async function removeOldAttempts(nowMs: number): Promise<void> {
  for (const id of await openAttemptIds()) {
    const attempt = await readAttempt(id);
    const sent = attempt ? Date.parse(attempt.at) : Number.NaN;
    if (!Number.isFinite(sent) || nowMs - sent > ATTEMPT_KEPT_MS) await closeAttempt(id);
  }
}
