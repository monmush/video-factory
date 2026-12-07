import type { Series, Session, Workspace } from "../shared/ipc";
import type { Note } from "../shared/notes";
import type { ProductMix } from "../shared/product-mix";
import { addMissingProducts, noteChanges, sameValue } from "../shared/turn-changes";
import { recordTurnChange } from "./turn-record";

export function joinProducts(series: Series, productIds: readonly string[]): void {
  for (const productId of addMissingProducts(series, productIds)) {
    recordTurnChange({ kind: "series-product", seriesId: series.id, productId });
  }
}

export function recordMix(session: Session, after: ProductMix | null): void {
  const before = session.settings?.productMix ?? null;
  if (sameValue(before, after)) return;
  recordTurnChange({ kind: "product-mix", sessionId: session.id, before, after });
}

interface NoteList {
  get(): Note[];
}

export function recordingNotes<T>(
  ws: Workspace,
  lists: (ws: Workspace) => NoteList[],
  change: () => T,
): T {
  const ids: (string | null)[] = [null, ...ws.series.map((s) => s.id)];
  const before = lists(ws).map((l) => [...l.get()]);
  const result = change();
  lists(ws).forEach((list, i) => {
    for (const c of noteChanges(ids[i] ?? null, before[i] ?? [], list.get())) recordTurnChange(c);
  });
  return result;
}
