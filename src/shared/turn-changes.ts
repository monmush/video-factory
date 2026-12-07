import type { ChatMessage, Series, TurnChange, Workspace } from "./ipc";
import type { Note } from "./notes";
import type { ProductMix } from "./product-mix";
import { GUIDE_SLOTS, type SeriesGuide } from "./series-guide";

export type FieldChange = Extract<TurnChange, { before: unknown }>;

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) {
    return (a ?? null) === (b ?? null);
  }
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const present = (o: object) =>
    Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const ka = present(a);
  const kb = present(b);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

const isField = (change: TurnChange): change is FieldChange => "before" in change;

const fieldKey = (change: FieldChange) => {
  const { before: _, after: __, ...target } = change;
  return JSON.stringify(target);
};

export function withChanges(list: TurnChange[] | undefined, added: TurnChange[]): TurnChange[] {
  let next = [...(list ?? [])];
  for (const change of added) {
    if (!isField(change)) {
      if (!next.some((c) => sameValue(c, change))) next.push(change);
      continue;
    }
    const key = fieldKey(change);
    const earlier = next.find((c): c is FieldChange => isField(c) && fieldKey(c) === key);
    next = next.filter((c) => !(isField(c) && fieldKey(c) === key));
    const merged = { ...change, before: earlier ? earlier.before : change.before };
    if (!sameValue(merged.before, merged.after)) next.push(merged);
  }
  return next;
}

export const undoCount = (m: Pick<ChatMessage, "undo">) =>
  (m.undo?.before.length ?? 0) + (m.undo?.added?.length ?? 0) + (m.undo?.changes?.length ?? 0);

export function addMissingProducts(series: Series, productIds: readonly string[]): string[] {
  const added = [...new Set(productIds)].filter((id) => !series.productIds.includes(id));
  series.productIds.push(...added);
  return added;
}

export function noteChanges(seriesId: string | null, before: Note[], after: Note[]): TurnChange[] {
  const removed = before.flatMap((note, index): TurnChange[] =>
    after.some((n) => sameValue(n, note)) ? [] : [{ kind: "note-removed", seriesId, note, index }],
  );
  const added = after.flatMap((note): TurnChange[] =>
    before.some((n) => sameValue(n, note)) ? [] : [{ kind: "note-added", seriesId, note }],
  );
  return [...removed, ...added];
}

const GUIDE_FIELDS = [...GUIDE_SLOTS, "productMention", "targetSec"];

export function guideChanges(
  seriesId: string,
  before: SeriesGuide | undefined,
  after: SeriesGuide | undefined,
): TurnChange[] {
  return GUIDE_FIELDS.flatMap((field): TurnChange[] => {
    const was = guideField(before, field);
    const now = guideField(after, field);
    return sameValue(was, now) ? [] : [{ kind: "guide", seriesId, field, before: was, after: now }];
  });
}

export type FieldState = "as-left" | "as-before" | "changed";

export function fieldState(change: FieldChange, current: unknown): FieldState {
  if (sameValue(current, change.after)) return "as-left";
  if (sameValue(current, change.before)) return "as-before";
  return "changed";
}

const seriesIn = (ws: Workspace, id: string) => ws.series.find((s) => s.id === id);

function noteList(ws: Workspace, seriesId: string | null) {
  if (seriesId === null) return { get: () => ws.notes ?? [], set: (l: Note[]) => (ws.notes = l) };
  const series = seriesIn(ws, seriesId);
  return {
    get: () => series?.notes ?? [],
    set: (l: Note[]) => {
      if (series) series.notes = l;
    },
  };
}

type GuideField = Record<string, unknown>;

export function guideField(guide: SeriesGuide | undefined, field: string): unknown {
  if (!guide) return null;
  if (field === "productMention") {
    return { productMention: guide.productMention, guessed: guide.productMentionGuessed };
  }
  if (field === "targetSec") return { targetSec: guide.targetSec, guessed: guide.targetSecGuessed };
  return (guide.lines as Record<string, unknown>)[field] ?? null;
}

function putGuideField(guide: SeriesGuide, field: string, value: unknown) {
  const v = (value ?? {}) as GuideField;
  if (field === "productMention") {
    guide.productMention = v.productMention as SeriesGuide["productMention"];
    if (v.guessed) guide.productMentionGuessed = true;
    else delete guide.productMentionGuessed;
    return;
  }
  if (field === "targetSec") {
    guide.targetSec = v.targetSec as number;
    if (v.guessed) guide.targetSecGuessed = true;
    else delete guide.targetSecGuessed;
    return;
  }
  const lines = guide.lines as Record<string, unknown>;
  if (value) lines[field] = value;
  else delete lines[field];
}

const mixOf = (ws: Workspace, sessionId: string) =>
  ws.sessions.find((s) => s.id === sessionId)?.settings?.productMix ?? null;

function putMix(ws: Workspace, sessionId: string, value: unknown) {
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) return;
  const { productMix: _, ...rest } = session.settings ?? {};
  const next = value ? { ...rest, productMix: value as ProductMix } : rest;
  if (Object.keys(next).length) session.settings = next;
  else delete session.settings;
}

type StoredChange = Exclude<TurnChange, { kind: "direction" }>;

export const isStored = (change: TurnChange): change is StoredChange => change.kind !== "direction";

function storedField(ws: Workspace, change: FieldChange): unknown {
  if (change.kind === "guide")
    return guideField(seriesIn(ws, change.seriesId)?.guide, change.field);
  if (change.kind === "product-mix") return mixOf(ws, change.sessionId);
  return undefined;
}

const addedNoteChanged = (ws: Workspace, change: Extract<TurnChange, { kind: "note-added" }>) => {
  const now = noteList(ws, change.seriesId)
    .get()
    .find((n) => n.id === change.note.id);
  return Boolean(now) && !sameValue(now, change.note);
};

export function canUndoIn(ws: Workspace, change: StoredChange): boolean {
  if (change.kind === "note-added") return !addedNoteChanged(ws, change);
  if (!isField(change)) return true;
  return fieldState(change, storedField(ws, change)) !== "changed";
}

export function undoIn(ws: Workspace, change: StoredChange): boolean {
  switch (change.kind) {
    case "series-product": {
      const series = seriesIn(ws, change.seriesId);
      if (series) series.productIds = series.productIds.filter((id) => id !== change.productId);
      return true;
    }
    case "note-added": {
      if (addedNoteChanged(ws, change)) return false;
      const list = noteList(ws, change.seriesId);
      list.set(list.get().filter((n) => n.id !== change.note.id));
      return true;
    }
    case "note-removed": {
      const list = noteList(ws, change.seriesId);
      if (list.get().some((n) => n.id === change.note.id)) return true;
      const next = [...list.get()];
      next.splice(Math.min(change.index, next.length), 0, change.note);
      list.set(next);
      return true;
    }
    case "guide":
    case "product-mix": {
      const state = fieldState(change, storedField(ws, change));
      if (state === "changed") return false;
      if (state === "as-before") return true;
      if (change.kind === "product-mix") putMix(ws, change.sessionId, change.before);
      else {
        const guide = seriesIn(ws, change.seriesId)?.guide;
        if (guide) putGuideField(guide, change.field, change.before);
      }
      return true;
    }
  }
}
