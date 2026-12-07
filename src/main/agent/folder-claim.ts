import { open, rm, stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

export interface ClaimTiming {
  staleMs: number;
  retryMs: number;
}

const CALM: ClaimTiming = { staleMs: 30_000, retryMs: 2_000 };

async function tryClaim(path: string, staleMs: number): Promise<boolean> {
  try {
    await (await open(path, "wx", 0o600)).close();
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const age = await stat(path).then(
    (s) => Date.now() - s.mtimeMs,
    () => 0,
  );
  if (age > staleMs) await rm(path, { force: true });
  return false;
}

export async function withClaim<T>(
  path: string,
  work: () => Promise<T>,
  stillWanted: () => Promise<boolean>,
  timing: ClaimTiming = CALM,
): Promise<T | null> {
  while (!(await tryClaim(path, timing.staleMs))) {
    if (!(await stillWanted())) return null;
    await delay(timing.retryMs);
  }
  try {
    return await work();
  } finally {
    await rm(path, { force: true });
  }
}
