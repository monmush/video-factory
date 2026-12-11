export type ListMoves = { moved: { key: string; delta: number }[]; entered: string[] };

const SMALLEST_MOVE_PX = 0.5;

export function planMoves(before: Map<string, number>, after: Map<string, number>): ListMoves {
  const moved: ListMoves["moved"] = [];
  const entered: string[] = [];
  for (const [key, top] of after) {
    const was = before.get(key);
    if (was === undefined) entered.push(key);
    else if (Math.abs(top - was) >= SMALLEST_MOVE_PX) moved.push({ key, delta: top - was });
  }
  return { moved, entered };
}

export const enterDelays = (count: number, gapMs: number, capMs: number): number[] =>
  Array.from({ length: count }, (_, i) => Math.min(i * gapMs, capMs));
