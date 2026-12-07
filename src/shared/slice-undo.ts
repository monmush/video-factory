import type { ChatMessage, SliceUndo, UndoSlice } from "./ipc";

export const sliceKey = (slice: UndoSlice) => JSON.stringify(slice);

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) {
    return (a ?? null) === (b ?? null);
  }
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

export function withSliceChange(list: SliceUndo[] | undefined, change: SliceUndo): SliceUndo[] {
  const key = sliceKey(change.slice);
  const earlier = list?.find((entry) => sliceKey(entry.slice) === key);
  const rest = (list ?? []).filter((entry) => sliceKey(entry.slice) !== key);
  const merged = { ...change, before: earlier ? earlier.before : change.before };
  return sameValue(merged.before, merged.after) ? rest : [...rest, merged];
}

export const changedSince = (entry: SliceUndo, current: unknown) =>
  !sameValue(entry.after, current);

export const undoCount = (m: Pick<ChatMessage, "undo">) =>
  (m.undo?.before.length ?? 0) + (m.undo?.added?.length ?? 0) + (m.undo?.restore?.length ?? 0);
