import { scriptNumber } from "@shared/board";
import type { Board } from "@shared/ipc";
import { type Stack, stacksOf, underIds, type VersionPicks } from "@shared/versions";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { api } from "./api";
import { showBoardNotice } from "./board-notice";
import { errorMessage } from "./errors";

const boards = new Map<string, Board>();
const loading = new Set<string>();
const failures = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const scriptsBeingMade = new Map<string, Set<string>>();

export function watchNewScript(sessionId: string, scriptId: string) {
  scriptsBeingMade.set(sessionId, new Set([...(scriptsBeingMade.get(sessionId) ?? []), scriptId]));
  const board = boards.get(sessionId);
  if (board) tellWhenWritten(sessionId, board);
}

function tellWhenWritten(sessionId: string, board: Board) {
  const watched = scriptsBeingMade.get(sessionId);
  for (const id of watched ?? []) {
    const script = board.scripts.find((s) => s.id === id);
    if (script?.status === "writing") continue;
    watched?.delete(id);
    if (!script || script.deletedAt) continue;
    const number = scriptNumber(script);
    showBoardNotice(sessionId, {
      text: script.status === "ready" ? `Đã tạo #${number}` : `Chưa viết được #${number}`,
      go: { label: "Mở", scriptId: id },
    });
  }
}

api.on("board:changed", ({ sessionId, board }) => {
  boards.set(sessionId, board);
  failures.delete(sessionId);
  tellWhenWritten(sessionId, board);
  emit();
});

const sessionsOnScreen = new Map<string, number>();
const RETRY_AFTER_FAILED_READ_MS = 2000;

function load(sessionId: string, retryOnceOnFailure: boolean) {
  if (boards.has(sessionId) || loading.has(sessionId)) return;
  loading.add(sessionId);
  if (failures.delete(sessionId)) emit();
  api
    .invoke("board:get", sessionId)
    .then((fresh) => {
      const pushedMeanwhile = boards.has(sessionId);
      if (!pushedMeanwhile) boards.set(sessionId, fresh);
      emit();
    })
    .catch((error) => {
      console.error(error);
      if (retryOnceOnFailure) {
        setTimeout(
          () => sessionsOnScreen.has(sessionId) && load(sessionId, false),
          RETRY_AFTER_FAILED_READ_MS,
        );
      } else {
        failures.set(sessionId, errorMessage(error));
        emit();
      }
    })
    .finally(() => loading.delete(sessionId));
}

export const reloadBoard = (sessionId: string) => load(sessionId, false);

export const useBoardError = (sessionId: string) =>
  useSyncExternalStore(subscribe, () => failures.get(sessionId) ?? null);

window.addEventListener("focus", () => {
  for (const sessionId of sessionsOnScreen.keys()) load(sessionId, false);
});

export function useBoard(sessionId: string): Board | null {
  const board = useSyncExternalStore(subscribe, () => boards.get(sessionId) ?? null);
  useEffect(() => {
    sessionsOnScreen.set(sessionId, (sessionsOnScreen.get(sessionId) ?? 0) + 1);
    load(sessionId, true);
    return () => {
      const count = (sessionsOnScreen.get(sessionId) ?? 1) - 1;
      if (count > 0) sessionsOnScreen.set(sessionId, count);
      else sessionsOnScreen.delete(sessionId);
    };
  }, [sessionId]);
  return board;
}

export interface BoardView {
  refs: string[];
  tableAsked: boolean;
  focusId: string | null;
  selection: string[];
}

const STACK_STORAGE_KEY = "hyan:stack-versions";

function storedStackVersions(): boolean {
  try {
    return localStorage.getItem(STACK_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

let stackVersions = storedStackVersions();

export const useStackVersions = () => useSyncExternalStore(subscribe, () => stackVersions);

export function preferStackVersions(on: boolean) {
  stackVersions = on;
  try {
    localStorage.setItem(STACK_STORAGE_KEY, on ? "on" : "off");
  } catch {}
  emit();
}

const NO_PICKS: VersionPicks = {};
const picksBySession = new Map<string, VersionPicks>();
const picksKey = (sessionId: string) => `hyan:version-picks:${sessionId}`;

function storedPicks(sessionId: string): VersionPicks {
  try {
    const stored = JSON.parse(localStorage.getItem(picksKey(sessionId)) ?? "null");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : NO_PICKS;
  } catch {
    return NO_PICKS;
  }
}

function picksOf(sessionId: string): VersionPicks {
  const known = picksBySession.get(sessionId);
  if (known) return known;
  const stored = storedPicks(sessionId);
  picksBySession.set(sessionId, stored);
  return stored;
}

export function forgetVersionPicks(sessionId: string) {
  picksBySession.delete(sessionId);
  try {
    localStorage.removeItem(picksKey(sessionId));
  } catch {}
}

export const useVersionPicks = (sessionId: string) =>
  useSyncExternalStore(subscribe, () => picksOf(sessionId));

export function pickVersion(sessionId: string, root: string, scriptId: string) {
  const picks = { ...picksOf(sessionId), [root]: { scriptId, pickedAt: new Date().toISOString() } };
  picksBySession.set(sessionId, picks);
  try {
    localStorage.setItem(picksKey(sessionId), JSON.stringify(picks));
  } catch {}
  emit();
}

export interface BoardStacks {
  stacked: boolean;
  stacks: Stack[];
  hidden: ReadonlySet<string>;
  canStack: boolean;
}

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

const stacksByScripts = new WeakMap<Board["scripts"], { picks: VersionPicks; stacks: Stack[] }>();

function sharedStacks(scripts: Board["scripts"], picks: VersionPicks): Stack[] {
  const known = stacksByScripts.get(scripts);
  if (known?.picks === picks) return known.stacks;
  const stacks = stacksOf(scripts, picks);
  stacksByScripts.set(scripts, { picks, stacks });
  return stacks;
}

export function useStacks(sessionId: string): BoardStacks {
  const board = useBoard(sessionId);
  const on = useStackVersions();
  const picks = useVersionPicks(sessionId);
  const scripts = board?.scripts;
  return useMemo(() => {
    const stacks = scripts ? sharedStacks(scripts, picks) : [];
    const canStack = stacks.some((stack) => stack.members.length > 1);
    return {
      stacked: on && canStack,
      stacks,
      hidden: on ? new Set(underIds(stacks)) : NOTHING_HIDDEN,
      canStack,
    };
  }, [scripts, picks, on]);
}

const DEFAULT_VIEW: BoardView = {
  refs: [],
  tableAsked: false,
  focusId: null,
  selection: [],
};

const views = new Map<string, BoardView>();

export function useBoardView(sessionId: string) {
  const view = useSyncExternalStore(subscribe, () => views.get(sessionId) ?? DEFAULT_VIEW);
  const update = useCallback(
    (patch: Partial<BoardView> | ((current: BoardView) => Partial<BoardView>)) => {
      const current = views.get(sessionId) ?? DEFAULT_VIEW;
      views.set(sessionId, {
        ...current,
        ...(typeof patch === "function" ? patch(current) : patch),
      });
      emit();
    },
    [sessionId],
  );
  return [view, update] as const;
}

export function toggleRef(sessionId: string, scriptId: string): boolean {
  const current = views.get(sessionId) ?? DEFAULT_VIEW;
  const added = !current.refs.includes(scriptId);
  views.set(sessionId, {
    ...current,
    refs: added ? [...current.refs, scriptId] : current.refs.filter((id) => id !== scriptId),
  });
  emit();
  return added;
}

export function requestCardFocus(sessionId: string, scriptId: string) {
  const current = views.get(sessionId) ?? DEFAULT_VIEW;
  views.set(sessionId, { ...current, focusId: scriptId });
  emit();
}

let pendingChatFocus: string | null = null;
let insertRequest: { sessionId: string; text: string } | null = null;
const focusListeners = new Set<() => void>();

export function requestChatFocus(sessionId: string, insert?: string) {
  pendingChatFocus = sessionId;
  if (insert) insertRequest = { sessionId, text: insert };
  for (const listener of focusListeners) listener();
}

export function onChatFocusRequest(listener: () => void) {
  focusListeners.add(listener);
  if (pendingChatFocus) listener();
  return () => {
    focusListeners.delete(listener);
  };
}

export function takeChatFocus(sessionId: string): boolean {
  if (pendingChatFocus !== sessionId) return false;
  pendingChatFocus = null;
  return true;
}

export function takeChatInsert(sessionId: string): string | null {
  if (insertRequest?.sessionId !== sessionId) return null;
  const { text } = insertRequest;
  insertRequest = null;
  return text;
}

export function addRefs(sessionId: string, scriptIds: string[]) {
  const current = views.get(sessionId) ?? DEFAULT_VIEW;
  const refs = [...current.refs, ...scriptIds.filter((id) => !current.refs.includes(id))];
  views.set(sessionId, { ...current, refs });
  emit();
}

export function mentionInChat(sessionId: string, scriptIds: string[], insert?: string) {
  addRefs(sessionId, scriptIds);
  requestChatFocus(sessionId, insert);
}

export const SCRIPT_DRAG_TYPE = "application/x-hyan-scripts";

export interface ScriptDrag {
  sessionId: string;
  ids: string[];
}

export function startScriptDrag(
  e: { dataTransfer: DataTransfer | null },
  drag: ScriptDrag,
  label: string,
) {
  if (!e.dataTransfer) return;
  e.dataTransfer.setData(SCRIPT_DRAG_TYPE, JSON.stringify(drag));
  e.dataTransfer.effectAllowed = "copy";
  const chip = document.createElement("div");
  chip.textContent = label;
  Object.assign(chip.style, {
    position: "fixed",
    top: "-1000px",
    left: "0",
    padding: "4px 10px",
    borderRadius: "8px",
    font: "500 13px system-ui, sans-serif",
    background: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    boxShadow: "0 4px 12px rgb(0 0 0 / 0.12)",
    whiteSpace: "nowrap",
  });
  document.body.append(chip);
  e.dataTransfer.setDragImage(chip, 12, 12);
  setTimeout(() => chip.remove(), 0);
}

export function readScriptDrag(e: { dataTransfer: DataTransfer | null }): ScriptDrag | null {
  try {
    const raw = e.dataTransfer?.getData(SCRIPT_DRAG_TYPE);
    return raw ? (JSON.parse(raw) as ScriptDrag) : null;
  } catch {
    return null;
  }
}

export const isScriptDrag = (e: { dataTransfer: DataTransfer | null }) =>
  Boolean(e.dataTransfer?.types.includes(SCRIPT_DRAG_TYPE));

export async function editAsNewVersion(sessionId: string, scriptId: string): Promise<string> {
  const id = await api.invoke("board:copy", { sessionId, scriptId });
  const current = views.get(sessionId) ?? DEFAULT_VIEW;
  views.set(sessionId, {
    ...current,
    focusId: id,
    refs: [...current.refs.filter((x) => x !== scriptId), id],
  });
  emit();
  requestChatFocus(sessionId);
  return id;
}
