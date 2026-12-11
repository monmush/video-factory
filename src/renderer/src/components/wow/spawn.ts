export const SPAWN_GAP_MS = 110;

export const nextSpawnAt = (lastSpawnAt: number, now: number, gapMs = SPAWN_GAP_MS) =>
  Math.max(now, lastSpawnAt + gapMs);
