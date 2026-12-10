import { boardOrder, numberIn } from "@shared/board";
import type { Script } from "@shared/ipc";
import { committedIds } from "@shared/ready-check";
import { seriesTargetSec } from "@shared/series-guide";
import { type Stack, stackOf } from "@shared/versions";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { lineOf, overBudgetOnCard, useBatchBudget } from "@/components/budget-bar";
import { api } from "@/lib/api";
import {
  editAsNewVersion,
  mentionInChat,
  pickVersion,
  reloadBoard,
  requestCardFocus,
  requestChatFocus,
  startScriptDrag,
  toggleRef,
  useBoard,
  useBoardError,
  useBoardView,
  useStacks,
  watchNewScript,
} from "@/lib/board";
import {
  type LineSaved,
  lineSavedNotice,
  removeScriptLine,
  useBoardNotice,
} from "@/lib/board-notice";
import { useHasPlace } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { BoardToast } from "./board-notice";
import { LoadError } from "./load-error";
import { Bars } from "./script-board/badges";
import { ScriptCard } from "./script-board/card";
import { moveFocusInTable, ScriptRows } from "./script-board/table";
import type { Box, CardActions, FocusRequest, SharedProps } from "./script-board/types";
import { placeIn, returnToRow } from "./video-table";

function isCardClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (target.closest("button, a, input, textarea, form")) return false;
  return !window.getSelection()?.toString();
}

let returnTo: string | null = null;

function useOpenedScript(sessionId: string) {
  const navigate = useNavigate();
  const opened = useSearch({ from: "/sessions/$sessionId/scripts" }).script ?? null;
  const show = (scriptId: string | null, replace = false) =>
    void navigate({
      to: "/sessions/$sessionId/scripts",
      params: { sessionId },
      search: scriptId ? { script: scriptId } : {},
      replace,
    });
  return {
    opened,
    open: (scriptId: string) => show(scriptId),
    follow: (scriptId: string) => show(scriptId, true),
    back: (scriptId: string) => {
      returnTo = scriptId;
      show(null);
    },
  };
}

const SELECTABLE_TEXT_OR_CONTROL = "dl, button, input, textarea, form";

const NOT_EMPTY_BOARD_SPACE = "[data-card], [data-reader], button, a, input, textarea, form";

export function ScriptBoard({ sessionId }: { sessionId: string }) {
  const board = useBoard(sessionId);
  const boardError = useBoardError(sessionId);
  const budget = useBatchBudget(sessionId);
  const [view, setView] = useBoardView(sessionId);
  const route = useOpenedScript(sessionId);
  const live = board ? boardOrder(board.scripts) : [];
  const onlyScript = live.length === 1 && !view.tableAsked ? live[0] : undefined;
  const opened = route.opened ?? onlyScript?.id ?? null;
  const { sessions, series } = useWorkspace();
  const session = sessions.find((s) => s.id === sessionId);
  const askedFocus = view.focusId;
  const [, setNotice] = useBoardNotice(sessionId);
  const selection = view.selection;
  const setSelection = (next: string[] | ((current: string[]) => string[])) =>
    setView((v) => ({ selection: typeof next === "function" ? next(v.selection) : next }));
  const [customiseId, setCustomiseId] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const root = useRef<HTMLElement>(null);
  const { stacked, stacks, hidden } = useStacks(sessionId);
  const videoJobs = useVideoJobs(sessionId);
  const action = useAction();
  const navigate = useNavigate();
  const placeReady = useHasPlace(sessionId);

  const follow = route.follow;
  const onlyId = onlyScript?.id;
  useEffect(() => {
    if (onlyId && !route.opened) follow(onlyId);
  }, [onlyId, route.opened, follow]);
  useEffect(() => {
    if (!askedFocus) return;
    if (opened && opened !== askedFocus) follow(askedFocus);
    else setFocus({ id: askedFocus });
    setView({ focusId: null });
  }, [askedFocus, opened, follow, setView]);

  useEffect(() => {
    if (!focus) return;
    const id = CSS.escape(focus.id);
    const target = root.current?.querySelector<HTMLElement>(`[data-video-open="${id}"]`);
    if (!target) return;
    setFocus(null);
    target.scrollIntoView({ block: "nearest", behavior: "smooth" });
    target.focus({ preventScroll: true });
  });

  const handledOpened = useRef(opened);
  useEffect(() => {
    const newlyOpened = opened !== handledOpened.current ? opened : null;
    handledOpened.current = opened;
    if (newlyOpened) root.current?.scrollIntoView({ block: "start" });
    for (const id of [focus?.id, newlyOpened]) {
      const stack = id && hidden.has(id) ? stackOf(stacks, id) : undefined;
      if (id && stack) pickVersion(sessionId, stack.root, id);
    }
  }, [focus, opened, hidden, stacks, sessionId]);

  const ready = Boolean(board && session);
  useEffect(() => {
    if (!ready || opened || !returnTo) return;
    returnToRow(returnTo);
    returnTo = null;
  }, [ready, opened]);

  useEffect(() => {
    if (!selection.some((id) => hidden.has(id))) return;
    setView((v) => ({ selection: v.selection.filter((id) => !hidden.has(id)) }));
  }, [selection, hidden, setView]);

  if (!board && boardError) {
    return <LoadError error={boardError} onRetry={() => reloadBoard(sessionId)} />;
  }
  if (!board || !session) return null;
  const scripts = boardOrder(board.scripts);
  const sent = new Set(committedIds(session, board.scripts));
  const jobOf = (id: string) => (sent.has(id) ? (videoJobs?.jobs.get(id) ?? null) : undefined);
  const pending = board.messages.some((m) => m.pending);
  const refs = view.refs.filter((id) => scripts.some((s) => s.id === id));
  const selected = selection.filter((id) => !hidden.has(id) && scripts.some((s) => s.id === id));
  const entries: Stack[] = stacked
    ? stacks
    : scripts.map((script) => ({ root: script.id, top: script, members: [script] }));
  const numberOf = (id: string) => numberIn(scripts, id);
  const stepVersion = (id: string, step: 1 | -1) => {
    const stack = stackOf(stacks, id);
    if (!stack || stack.members.length < 2) return;
    const count = stack.members.length;
    const at = stack.members.findIndex((member) => member.id === id);
    const next = stack.members[(at + step + count) % count];
    if (!next) return;
    pickVersion(sessionId, stack.root, next.id);
    setFocus({ id: next.id });
  };

  const run = action.run;
  const followCopy = (saved: LineSaved) => {
    if (!saved.copied) return;
    if (opened) follow(saved.scriptId);
    else setFocus({ id: saved.scriptId });
  };

  const actions: CardActions = {
    duplicate: (ids) =>
      run(async () => {
        const copies = await api.invoke("board:duplicate", { sessionId, scriptIds: ids });
        setSelection([]);
        const [only] = copies;
        const [source] = ids;
        if (copies.length !== 1 || !only || !source) {
          setNotice({ text: `Đã nhân bản ${copies.length} kịch bản` });
          return;
        }
        requestCardFocus(sessionId, only);
        const from = numberOf(source);
        setNotice({
          text: `Đã nhân bản từ #${from}`,
          go: { label: `Về #${from}`, scriptId: source },
        });
      }),
    variant: (id, direction) =>
      run(async () => {
        const made = await api.invoke("board:variant", { sessionId, scriptId: id, direction });
        watchNewScript(sessionId, made);
        if (!opened) requestCardFocus(sessionId, made);
      }),
    pin: (id, pinned) => run(() => api.invoke("board:pin", { sessionId, scriptId: id, pinned })),
    remove: (id) => actions.removeMany([id]),
    removeMany: (ids) =>
      run(async () => {
        await api.invoke("board:delete", { sessionId, ids });
        setView((v) => ({ refs: v.refs.filter((x) => !ids.includes(x)) }));
        setSelection([]);
        setNotice({
          text: ids.length > 1 ? `Đã xóa ${ids.length} kịch bản` : "Đã xóa kịch bản",
          restore: ids,
        });
      }),
    pinMany: (ids, pinned) =>
      run(() =>
        Promise.all(ids.map((id) => api.invoke("board:pin", { sessionId, scriptId: id, pinned }))),
      ),
    refMany: (ids) => mentionInChat(sessionId, ids),
    edit: (id) =>
      run(async () => {
        await editAsNewVersion(sessionId, id);
        setSelection([]);
      }),
    customise: (id) => {
      if (!opened) route.open(id);
      setCustomiseId(id);
    },
    retry: (id) => run(() => api.invoke("board:retry", { sessionId, scriptId: id })),
    setProduct: (id, productId) =>
      run(async () => {
        const changed = await api.invoke("board:set-product", {
          sessionId,
          scriptId: id,
          productId,
        });
        if (changed) setNotice({ text: "Đã đổi sản phẩm", undoOf: changed.scriptId });
      }),
    editLine: async (id, edit) => {
      let saved: LineSaved | null = null;
      const ok = await run(async () => {
        saved = await api.invoke("board:edit-line", { sessionId, scriptId: id, ...edit });
      });
      if (!ok) return "failed";
      const result = saved as LineSaved | null;
      if (!result) return null;
      setNotice(lineSavedNotice(result, "Đã sửa lời thoại"));
      followCopy(result);
      return result;
    },
    removeLine: async (id, removal) => {
      let removed: LineSaved | null = null;
      const ok = await run(async () => {
        removed = await removeScriptLine(sessionId, id, removal);
      });
      if (ok && removed) followCopy(removed);
      return ok;
    },
    stageMany: (ids) =>
      run(() =>
        placeReady
          ? api.invoke("video:stage", { sessionId, scriptIds: ids })
          : navigate({ to: "/sessions/$sessionId/staging", params: { sessionId } }),
      ),
    toggleRef: (id) => {
      if (toggleRef(sessionId, id)) requestChatFocus(sessionId);
    },
    open: route.open,
  };

  const onCardKey = (e: KeyboardEvent<HTMLElement>, id: string) => {
    const onOpenControl = (e.target as HTMLElement).dataset.videoOpen === id;
    if (e.target !== e.currentTarget && !onOpenControl) return;
    if (e.key === "[" || e.key === "]") {
      e.preventDefault();
      stepVersion(id, e.key === "]" ? 1 : -1);
      return;
    }
    if (moveFocusInTable(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      actions.open(id);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      actions.remove(id);
    }
  };

  const toggleSelected = (id: string) =>
    setSelection((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  const onSelectClick = (e: MouseEvent, id: string) => {
    if (!(e.metaKey || e.ctrlKey || e.shiftKey) || !isCardClick(e)) return false;
    e.preventDefault();
    toggleSelected(id);
    return true;
  };

  const dragProps = (script: Script, number: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.draggable = !(e.target as HTMLElement).closest(SELECTABLE_TEXT_OR_CONTROL);
    },
    onDragStart: (e: DragEvent<HTMLElement>) => {
      const ids = selected.includes(script.id)
        ? scripts.filter((s) => selected.includes(s.id)).map((s) => s.id)
        : [script.id];
      const label =
        ids.length > 1 ? `${ids.length} kịch bản` : `#${number} ${script.title || "Kịch bản"}`;
      startScriptDrag(e, { sessionId, ids }, label);
    },
  });

  const onBoardPointerDown = (e: PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (e.button !== 0 || target.closest(NOT_EMPTY_BOARD_SPACE)) return;
    const el = root.current;
    if (!el) return;
    const start = { x: e.clientX, y: e.clientY };
    const base = e.metaKey || e.ctrlKey || e.shiftKey ? selected : [];
    let moved = false;
    const onMove = (ev: globalThis.PointerEvent) => {
      const rect = {
        left: Math.min(start.x, ev.clientX),
        top: Math.min(start.y, ev.clientY),
        right: Math.max(start.x, ev.clientX),
        bottom: Math.max(start.y, ev.clientY),
      };
      if (!moved && rect.right - rect.left < 4 && rect.bottom - rect.top < 4) return;
      moved = true;
      const origin = el.getBoundingClientRect();
      setBox({
        x: rect.left - origin.left,
        y: rect.top - origin.top,
        w: rect.right - rect.left,
        h: rect.bottom - rect.top,
      });
      const hits = [...el.querySelectorAll<HTMLElement>("[data-script-id]")]
        .filter((card) => {
          const r = card.getBoundingClientRect();
          return (
            r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top
          );
        })
        .map((card) => card.dataset.scriptId as string);
      setSelection([...new Set([...base, ...hits])]);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      setBox(null);
      if (!moved) setSelection(base);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    e.preventDefault();
  };

  const openedScript = opened ? scripts.find((s) => s.id === opened) : undefined;
  const back = (scriptId: string) => {
    setView({ tableAsked: true });
    route.back(scriptId);
  };
  const sessionSeries = series.find((x) => x.id === session.seriesId);
  const seriesProductIds = sessionSeries?.productIds ?? [];
  const shared: SharedProps = {
    sessionId,
    overBudgetUsd: (id) => {
      const line = lineOf(budget, id);
      return !sent.has(id) && overBudgetOnCard(line) ? line.usd : null;
    },
    seriesProductIds,
    seriesTargetSec: seriesTargetSec(sessionSeries ?? {}),
    sourceOf: (id) => board.scripts.find((x) => x.id === id),
    jobOf,
    refs,
    actions,
    onCardKey,
    selected,
    onSelectClick,
    toggleSelected,
    dragProps,
    customiseId,
    clearCustomise: () => setCustomiseId(null),
  };

  return (
    <section
      ref={root}
      aria-label="Bảng kịch bản"
      className={cn("relative min-h-full", !openedScript && "px-6 pt-2 pb-8")}
      onPointerDown={onBoardPointerDown}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected.length) setSelection([]);
      }}
    >
      {box && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 rounded-sm border border-ring bg-ring/10"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      )}
      {openedScript ? (
        <div className="min-h-full">
          <ScriptCard
            key={openedScript.id}
            script={openedScript}
            number={numberOf(openedScript.id)}
            place={placeIn(
              entries.map((entry) => entry.top),
              openedScript.id,
              follow,
              () => back(openedScript.id),
            )}
            {...shared}
          />
        </div>
      ) : scripts.length === 0 ? (
        pending ? (
          <div className="mx-auto max-w-6xl rounded-xl border bg-card p-4">
            <Bars />
          </div>
        ) : (
          <p className="px-1 pt-2 text-muted-foreground">Chưa có kịch bản.</p>
        )
      ) : (
        <ScriptRows entries={entries} numberOf={numberOf} {...shared} />
      )}

      <BoardToast sessionId={sessionId} error={action.error} onClearError={action.clear} />
    </section>
  );
}
