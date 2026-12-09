export type RunEntry<T> = { kind: "item"; item: T } | { kind: "folded"; items: T[] };

export const VISIBLE_AT_RUN_END = 2;
const SHORTEST_FOLD = 2;

export function foldedRuns<T>(
  items: readonly T[],
  isActivity: (item: T) => boolean,
  visibleAtEnd = VISIBLE_AT_RUN_END,
): RunEntry<T>[] {
  const entries: RunEntry<T>[] = [];
  let run: T[] = [];
  const closeRun = () => {
    const folded = run.length - visibleAtEnd;
    if (folded >= SHORTEST_FOLD) entries.push({ kind: "folded", items: run.slice(0, folded) });
    for (const item of folded >= SHORTEST_FOLD ? run.slice(folded) : run) {
      entries.push({ kind: "item", item });
    }
    run = [];
  };
  for (const item of items) {
    if (isActivity(item)) {
      run.push(item);
      continue;
    }
    closeRun();
    entries.push({ kind: "item", item });
  }
  closeRun();
  return entries;
}
