import type { SliceUndo, UndoSlice, Workspace } from "../shared/ipc";
import type { Note } from "../shared/notes";
import type { ProductMix } from "../shared/product-mix";
import type { SeriesGuide } from "../shared/series-guide";
import { changedSince, withSliceChange } from "../shared/slice-undo";
import * as board from "./board";
import { turnUndo } from "./board-undo";
import { getWorkspace, mutate } from "./store";
import * as video from "./video/runner";

export const CHANGED_SINCE = "Đã có thay đổi mới hơn sau lần này nên không hoàn tác được.";

type StoredSlice = Exclude<UndoSlice, { kind: "direction" }>;

const isStored = (slice: UndoSlice): slice is StoredSlice => slice.kind !== "direction";

const seriesOf = (ws: Workspace, id: string) => ws.series.find((s) => s.id === id);

function storedValue(ws: Workspace, slice: StoredSlice): unknown {
  switch (slice.kind) {
    case "notes":
      return slice.seriesId === null
        ? (ws.notes ?? [])
        : (seriesOf(ws, slice.seriesId)?.notes ?? []);
    case "guide":
      return seriesOf(ws, slice.seriesId)?.guide ?? null;
    case "series-products":
      return seriesOf(ws, slice.seriesId)?.productIds ?? [];
    case "product-mix":
      return ws.sessions.find((s) => s.id === slice.sessionId)?.settings?.productMix ?? null;
  }
}

function putStored(ws: Workspace, slice: StoredSlice, value: unknown) {
  if (slice.kind === "notes" && slice.seriesId === null) {
    ws.notes = value as Note[];
    return;
  }
  if (slice.kind === "product-mix") {
    const session = ws.sessions.find((s) => s.id === slice.sessionId);
    if (!session) return;
    const { productMix: _, ...rest } = session.settings ?? {};
    session.settings = value ? { ...rest, productMix: value as ProductMix } : rest;
    return;
  }
  const series = seriesOf(ws, slice.seriesId as string);
  if (!series) return;
  if (slice.kind === "notes") series.notes = value as Note[];
  if (slice.kind === "series-products") series.productIds = value as string[];
  if (slice.kind === "guide") {
    if (value) series.guide = value as SeriesGuide;
    else delete series.guide;
  }
}

async function readSlice(slice: UndoSlice): Promise<unknown> {
  if (slice.kind === "direction") return video.directionOf(slice.sessionId, slice.scriptId);
  return storedValue(await getWorkspace(), slice);
}

export async function withUndo<T>(
  sessionId: string,
  log: board.TurnLog,
  slices: UndoSlice[],
  work: () => Promise<T>,
): Promise<T> {
  const before = await Promise.all(slices.map(readSlice));
  try {
    return await work();
  } finally {
    const after = await Promise.all(slices.map(readSlice));
    await board.mutateBoard(sessionId, (b) => {
      const undo = turnUndo(b, log);
      if (!undo) return;
      slices.forEach((slice, i) => {
        undo.restore = withSliceChange(undo.restore, { slice, before: before[i], after: after[i] });
      });
    });
  }
}

export async function assertRestorable(entries: SliceUndo[]): Promise<void> {
  for (const entry of entries) {
    if (entry.slice.kind === "direction") {
      const { sessionId, scriptId } = entry.slice;
      if (await video.videoStarted(sessionId, scriptId)) throw new Error(CHANGED_SINCE);
    }
    if (changedSince(entry, await readSlice(entry.slice))) throw new Error(CHANGED_SINCE);
  }
}

export async function restoreSlices(entries: SliceUndo[]): Promise<void> {
  const stored = entries.filter((e): e is SliceUndo & { slice: StoredSlice } => isStored(e.slice));
  if (stored.length) {
    await mutate((ws) => {
      for (const entry of [...stored].reverse()) {
        if (!changedSince(entry, storedValue(ws, entry.slice))) {
          putStored(ws, entry.slice, entry.before);
        }
      }
    });
  }
  for (const entry of entries) {
    if (entry.slice.kind !== "direction") continue;
    await video.restoreDirection(
      entry.slice.sessionId,
      entry.slice.scriptId,
      entry.after,
      entry.before,
    );
  }
}
