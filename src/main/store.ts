import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { BrowserWindow, shell } from "electron";
import { type Bookend, type BookendSlot, seriesBookends } from "../shared/bookends";
import { type SeriesBudget, seriesBudget } from "../shared/cost/budget";
import { type AvailableFormat, availableFormat } from "../shared/formats";
import {
  type AssetKind,
  SERIES_ASSET_FIELD,
  type Series,
  type SeriesInput,
  type SeriesUpdate,
  type Session,
  type SessionSettings,
  type Workspace,
} from "../shared/ipc";
import { type SavedPictures, withMadePictures } from "../shared/made-picture";
import type { VideoOrder } from "../shared/make-order";
import { seriesModels } from "../shared/models";
import { MAX_NOTE_LENGTH, type Note, type NoteArea, putNote } from "../shared/notes";
import { withoutOutdatedChecks } from "../shared/place-check";
import {
  liveProductChoice,
  mixProblem,
  type ProductChoice,
  type ProductMix,
} from "../shared/product-mix";
import { withoutOldSeriesFields } from "../shared/saved-series";
import {
  answerQuestion,
  editGuide,
  type GuideEdit,
  guideFromText,
  type SeriesGuide,
  savedGuide,
  seriesTargetSec,
} from "../shared/series-guide";
import { automaticSessionName, sessionDayName } from "../shared/session-name";
import { shouldRecordWork } from "../shared/sidebar-groups";
import { guideChanges } from "../shared/turn-changes";
import { type SavedAsset, withVoiceTexts } from "../shared/voices";
import { dataFile, mediaDir, writeJsonAtomic } from "./paths";
import { joinProducts, recordingNotes, recordMix } from "./recorded-edits";
import { recordTurnChange } from "./turn-record";

const FILE = "workspace.json";
const empty = (): Workspace => ({ version: 1, series: [], sessions: [], assets: [] });

let cache: Workspace | null = null;

function withoutOldSessionFields(session: Session): Session {
  if (!session.settings) return session;
  const { productMix, subtitles, autoFixPictures } = session.settings;
  const { settings: _, ...rest } = session;
  const settings: SessionSettings = {
    ...(productMix ? { productMix } : {}),
    ...(subtitles === false ? { subtitles } : {}),
    ...(autoFixPictures === true ? { autoFixPictures } : {}),
  };
  return Object.keys(settings).length ? { ...rest, settings } : rest;
}
let writesInOrder: Promise<unknown> = Promise.resolve();

async function load(): Promise<Workspace> {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(await readFile(dataFile(FILE), "utf8")) as Workspace;
    cache = { ...empty(), ...parsed };
    cache.series = cache.series.map(withoutOldSeriesFields);
    cache.sessions = cache.sessions.map(withoutOldSessionFields);
    cache.assets = withVoiceTexts(
      (cache.assets as SavedPictures[])
        .map(withMadePictures)
        .map(withoutOutdatedChecks) as SavedAsset[],
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    cache = empty();
  }
  return cache;
}

export function mutate<T>(change: (ws: Workspace) => T | Promise<T>): Promise<T> {
  const run = writesInOrder.then(async () => {
    const ws = structuredClone(await load());
    const result = await change(ws);
    await writeJsonAtomic(dataFile(FILE), ws);
    cache = ws;
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("workspace:changed", ws);
    return result;
  });
  writesInOrder = run.catch(() => undefined);
  return run;
}

export function afterPendingChanges<T>(work: (ws: Workspace) => T | Promise<T>): Promise<T> {
  const run = writesInOrder.then(async () => work(structuredClone(await load())));
  writesInOrder = run.catch(() => undefined);
  return run;
}

const now = () => new Date().toISOString();

export async function getWorkspace(): Promise<Workspace> {
  return structuredClone(await load());
}

function nameFrom(guidance: string): string {
  const line =
    guidance
      .trim()
      .split(/[\n.!?]/)[0]
      ?.trim() ?? "";
  if (line.length <= 48) return line;
  return `${line.slice(0, 48).replace(/\s+\S*$/, "")}…`;
}

function assetIds(ws: Workspace, ids: string[], kind: AssetKind): string[] {
  return [...new Set(ids)].filter((id) => ws.assets.some((a) => a.id === id && a.kind === kind));
}

export interface NewSeriesDirection {
  edit: GuideEdit;
  castMentioned?: number;
}

function directionGuide(
  direction: NewSeriesDirection,
  format: AvailableFormat | null,
): SeriesGuide {
  const start = guideFromText("");
  const guide = editGuide(
    format ? { ...start, targetSec: format.targetSec } : start,
    direction.edit,
  );
  return direction.castMentioned ? { ...guide, castMentioned: direction.castMentioned } : guide;
}

export const newSeriesTargetSec = (
  format: AvailableFormat | null,
  direction: NewSeriesDirection | undefined,
) =>
  direction
    ? directionGuide(direction, format).targetSec
    : seriesTargetSec({ format: format?.kind });

export function createSeries(
  given: SeriesInput | ((ws: Readonly<Workspace>) => SeriesInput),
  direction?: NewSeriesDirection,
  budget?: SeriesBudget,
): Promise<Series> {
  return mutate(async (ws) => {
    const input = typeof given === "function" ? given(ws) : given;
    const guidance = input.guidance.trim();
    const format = availableFormat(input.format);
    const chosenModels = seriesModels(input.models);
    const series: Series = {
      id: randomUUID(),
      name: input.name.trim() || nameFrom(guidance) || "Series mới",
      guidance,
      ...(format ? { format: format.kind } : {}),
      ...(direction ? { guide: directionGuide(direction, format) } : {}),
      characterIds: assetIds(ws, input.characterIds, "character"),
      productIds: assetIds(ws, input.productIds, "product"),
      environmentIds: assetIds(ws, input.environmentIds ?? [], "environment"),
      ...(chosenModels ? { models: chosenModels } : {}),
      ...(input.reuseMaterial === false ? { reuseMaterial: false } : {}),
      ...(input.inventPlaces ? { inventPlaces: true } : {}),
      ...(budget ? { budget } : {}),
      createdAt: now(),
      updatedAt: now(),
    };
    ws.series.push(series);
    await mkdir(mediaDir(series.id), { recursive: true });
    return series;
  });
}

const currentGuide = (series: Series) => series.guide ?? guideFromText(series.guidance);

function applyGuideEdit(series: Series, edit: GuideEdit) {
  const before = currentGuide(series);
  series.guide = savedGuide(before, edit, now());
  for (const change of guideChanges(series.id, before, series.guide)) recordTurnChange(change);
}

export function addSeriesProducts(seriesId: string, productIds: readonly string[]): Promise<null> {
  return mutate((ws) => {
    const series = ws.series.find((s) => s.id === seriesId);
    if (!series) throw new Error(`Series not found: ${seriesId}`);
    const known = productIds.filter((id) =>
      ws.assets.some((a) => a.id === id && a.kind === "product"),
    );
    joinProducts(series, known);
    if (known.length) series.updatedAt = now();
    return null;
  });
}

export type SeriesChange = Omit<SeriesUpdate, "id" | "bookends"> & {
  budget?: SeriesBudget | null;
};

export function changeSeries(
  id: string,
  derive: (
    current: Readonly<Series>,
    ws: Readonly<Workspace>,
  ) => SeriesChange | Promise<SeriesChange>,
): Promise<Series> {
  return mutate(async (ws) => {
    const series = ws.series.find((s) => s.id === id);
    if (!series) throw new Error(`Series not found: ${id}`);
    const input = await derive(structuredClone(series), ws);
    if (input.name !== undefined) series.name = input.name.trim() || series.name;
    if (input.guidance !== undefined) series.guidance = input.guidance.trim();
    if (input.guide) applyGuideEdit(series, input.guide);
    if (input.pinned !== undefined) setPinned(series, input.pinned);
    if (input.models !== undefined) {
      const picked = seriesModels(input.models);
      if (picked) series.models = picked;
      else delete series.models;
    }
    if (input.reuseMaterial !== undefined) series.reuseMaterial = input.reuseMaterial !== false;
    if (input.inventPlaces === true) series.inventPlaces = true;
    if (input.inventPlaces === false) delete series.inventPlaces;
    if (input.budget !== undefined) {
      const budget = seriesBudget(input.budget);
      if (budget) series.budget = budget;
      else delete series.budget;
    }
    for (const [kind, field] of Object.entries(SERIES_ASSET_FIELD) as [
      AssetKind,
      (typeof SERIES_ASSET_FIELD)[AssetKind],
    ][]) {
      const ids = input[field];
      if (Array.isArray(ids)) (series[field] as string[]) = assetIds(ws, ids, kind);
    }
    if (input.productChoice !== undefined) setProductChoice(ws, series, input.productChoice);
    if (!liveProductChoice(series)) delete series.productChoice;
    series.updatedAt = now();
    return series;
  });
}

function setProductChoice(ws: Workspace, series: Series, choice: ProductChoice | null) {
  if (choice === null) {
    delete series.productChoice;
    return;
  }
  if (choice === "none") {
    series.productChoice = "none";
    return;
  }
  if (!ws.assets.some((a) => a.id === choice.productId && a.kind === "product")) {
    throw new Error("Không tìm thấy sản phẩm");
  }
  joinProducts(series, [choice.productId]);
  series.productChoice = { productId: choice.productId };
}

export type PlacedBookends = Partial<Record<BookendSlot, Bookend | null>>;

export function setSeriesBookends(
  id: string,
  placed: PlacedBookends,
): Promise<{ series: Series; replaced: string[] }> {
  return mutate((ws) => {
    const series = ws.series.find((s) => s.id === id);
    if (!series) throw new Error(`Series not found: ${id}`);
    const before = series.bookends ?? {};
    const next = { ...before };
    const replaced: string[] = [];
    for (const [slot, bookend] of Object.entries(placed) as [BookendSlot, Bookend | null][]) {
      const old = before[slot];
      if (old && old.file !== bookend?.file) replaced.push(old.file);
      if (bookend) next[slot] = bookend;
      else delete next[slot];
    }
    const kept = seriesBookends(next);
    if (kept) series.bookends = kept;
    else delete series.bookends;
    series.updatedAt = now();
    return { series, replaced };
  });
}

export function answerSeriesQuestion(input: {
  id: string;
  questionId: string;
  option: number | null;
}): Promise<Series> {
  return mutate((ws) => {
    const series = ws.series.find((s) => s.id === input.id);
    if (!series) throw new Error(`Series not found: ${input.id}`);
    if (!series.guide) return series;
    const option = typeof input.option === "number" ? input.option : null;
    series.guide = answerQuestion(series.guide, input.questionId, option);
    series.updatedAt = now();
    return series;
  });
}

export function saveDraftedGuide(id: string, guide: SeriesGuide, title: string): Promise<Series> {
  return mutate((ws) => {
    const series = ws.series.find((s) => s.id === id);
    if (!series) throw new Error(`Series not found: ${id}`);
    if (series.guide) return series;
    series.guide = guide;
    if (title && series.name === nameFrom(series.guidance)) series.name = title;
    series.updatedAt = now();
    return series;
  });
}

export function deleteSeries(id: string): Promise<null> {
  return mutate(async (ws) => {
    if (!ws.series.some((s) => s.id === id)) return null;
    ws.series = ws.series.filter((s) => s.id !== id);
    ws.sessions = ws.sessions.filter((s) => s.seriesId !== id);
    await shell.trashItem(mediaDir(id)).catch(() => undefined);
    return null;
  });
}

function setPinned(item: { pinnedAt?: string }, pinned: boolean) {
  if (pinned) item.pinnedAt ??= now();
  else delete item.pinnedAt;
}

function setDone(session: Session, done: boolean) {
  if (!done) {
    delete session.doneAt;
    return;
  }
  session.doneAt ??= now();
  delete session.pinnedAt;
}

export function updateSession(input: {
  id: string;
  name?: string;
  pinned?: boolean;
  done?: boolean;
  archived?: boolean;
  settings?: {
    productMix?: ProductMix | null;
    subtitles?: false | null;
    autoFixPictures?: true | null;
  };
}): Promise<Session> {
  return mutate((ws) => {
    const session = ws.sessions.find((s) => s.id === input.id);
    if (!session) throw new Error(`Session not found: ${input.id}`);
    if (input.name !== undefined) session.name = input.name.trim() || session.name;
    if (input.pinned !== undefined) setPinned(session, input.pinned);
    if (input.done !== undefined) setDone(session, input.done);
    if (input.archived !== undefined) setArchived(session, input.archived);
    if (input.settings) {
      const next: SessionSettings = { ...session.settings };
      const mix = input.settings.productMix;
      if (mix === null || (mix && mix.length === 0)) delete next.productMix;
      else if (mix) {
        const problem = mixProblem(mix, (id) =>
          ws.assets.some((a) => a.id === id && a.kind === "product"),
        );
        if (problem) throw new Error(problem);
        next.productMix = mix.map(({ productId, share }) => ({ productId, share }));
        const series = ws.series.find((s) => s.id === session.seriesId);
        if (series)
          joinProducts(
            series,
            mix.map((m) => m.productId),
          );
      }
      recordMix(session, next.productMix ?? null);
      if (input.settings.subtitles === false) next.subtitles = false;
      else if (input.settings.subtitles === null) delete next.subtitles;
      if (input.settings.autoFixPictures === true) next.autoFixPictures = true;
      else if (input.settings.autoFixPictures === null) delete next.autoFixPictures;
      if (Object.keys(next).length) session.settings = next;
      else delete session.settings;
    }
    session.updatedAt = now();
    return session;
  });
}

function setArchived(session: Session, archived: boolean) {
  if (!archived) {
    delete session.archivedAt;
    return;
  }
  session.archivedAt = now();
  delete session.pinnedAt;
}

function workChanges(ws: Workspace, id: string): boolean {
  const session = ws.sessions.find((s) => s.id === id);
  if (!session) return false;
  return Boolean(session.archivedAt || session.doneAt) || shouldRecordWork(ws, id);
}

export async function recordSessionWork(id: string): Promise<void> {
  const at = new Date();
  if (!workChanges(await getWorkspace(), id)) return;
  await mutate((ws) => {
    const session = ws.sessions.find((s) => s.id === id);
    if (!session) return;
    delete session.archivedAt;
    delete session.doneAt;
    session.lastWorkedAt = at.toISOString();
  });
}

export function deleteSession(id: string): Promise<null> {
  return mutate(async (ws) => {
    const session = ws.sessions.find((s) => s.id === id);
    if (!session) return null;
    ws.sessions = ws.sessions.filter((s) => s.id !== id);
    await shell.trashItem(mediaDir(session.seriesId, id)).catch(() => undefined);
    return null;
  });
}

export function approveSession(sessionId: string, scriptIds: string[]): Promise<Session> {
  return mutate((ws) => {
    const session = ws.sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    if (session.approvedAt && !session.committedScriptIds) return session;
    const committed = session.committedScriptIds ?? [];
    session.committedScriptIds = [
      ...committed,
      ...scriptIds.filter((id) => !committed.includes(id)),
    ];
    session.approvedAt ??= now();
    session.updatedAt = now();
    return session;
  });
}

export function changeOrder(
  sessionId: string,
  change: (order: VideoOrder | undefined) => VideoOrder | undefined,
): Promise<VideoOrder | undefined> {
  return mutate((ws) => {
    const session = ws.sessions.find((s) => s.id === sessionId);
    if (!session) return undefined;
    const next = change(session.order);
    if (next) session.order = next;
    else delete session.order;
    return next;
  });
}

export function createSession(input: {
  seriesId: string;
  request?: string;
  name?: string;
}): Promise<Session> {
  return mutate(async (ws) => {
    const series = ws.series.find((s) => s.id === input.seriesId);
    if (!series) {
      throw new Error(`Series not found: ${input.seriesId}`);
    }
    const today = new Date();
    const base = sessionDayName(today);
    const sameDay = ws.sessions.filter(
      (s) => s.seriesId === input.seriesId && s.name.startsWith(base),
    ).length;
    const session: Session = {
      id: randomUUID(),
      seriesId: input.seriesId,
      name: input.name?.trim() || automaticSessionName(today, sameDay),
      ...(input.request?.trim() ? { request: input.request.trim() } : {}),
      approvedAt: null,
      createdAt: now(),
      updatedAt: now(),
    };
    ws.sessions.unshift(session);
    await mkdir(mediaDir(session.seriesId, session.id), { recursive: true });
    return session;
  });
}

function noteList(ws: Workspace, seriesId: string | null) {
  if (seriesId === null) return { get: () => ws.notes ?? [], set: (l: Note[]) => (ws.notes = l) };
  const series = ws.series.find((s) => s.id === seriesId);
  if (!series) throw new Error(`Series not found: ${seriesId}`);
  return { get: () => series.notes ?? [], set: (l: Note[]) => (series.notes = l) };
}

const cleanNote = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LENGTH);

export function saveNote(input: {
  seriesId: string | null;
  text: string;
  area: NoteArea;
  replaceId?: string;
  from?: Note["from"];
}): Promise<{ note: Note; replaced: boolean }> {
  return mutate((ws) => recordingNotes(ws, allNoteLists, () => saveNoteIn(ws, input)));
}

function saveNoteIn(
  ws: Workspace,
  input: Parameters<typeof saveNote>[0],
): { note: Note; replaced: boolean } {
  const text = cleanNote(input.text);
  if (!text) throw new Error("Ghi nhớ trống");
  const target = noteList(ws, input.seriesId);
  const note: Note = {
    id: randomUUID(),
    text,
    area: input.area,
    at: now(),
    ...(input.from ? { from: input.from } : {}),
  };
  let moved = false;
  if (input.replaceId && !target.get().some((n) => n.id === input.replaceId)) {
    for (const list of allNoteLists(ws)) {
      if (list.get().some((n) => n.id === input.replaceId)) {
        list.set(list.get().filter((n) => n.id !== input.replaceId));
        moved = true;
      }
    }
  }
  const { list, replaced } = putNote(target.get(), note, input.replaceId);
  target.set(list);
  const saved = list.find((n) => n.text === text) ?? note;
  return { note: saved, replaced: replaced || moved };
}

function allNoteLists(ws: Workspace) {
  return [noteList(ws, null), ...ws.series.map((s) => noteList(ws, s.id))];
}

export function updateNote(id: string, text: string): Promise<null> {
  return mutate((ws) => {
    const clean = cleanNote(text);
    if (!clean) throw new Error("Ghi nhớ trống");
    for (const list of allNoteLists(ws)) {
      if (list.get().some((n) => n.id === id)) {
        list.set(list.get().map((n) => (n.id === id ? { ...n, text: clean } : n)));
      }
    }
    return null;
  });
}

export function removeNote(id: string): Promise<null> {
  return mutate((ws) =>
    recordingNotes(ws, allNoteLists, () => {
      for (const list of allNoteLists(ws)) {
        if (list.get().some((n) => n.id === id)) list.set(list.get().filter((n) => n.id !== id));
      }
      return null;
    }),
  );
}
