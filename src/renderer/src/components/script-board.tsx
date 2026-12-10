import { boardOrder, formatSeconds, numberIn } from "@shared/board";
import { formatCost } from "@shared/credits";
import { editsInPlace } from "@shared/edit-in-place";
import type { Script } from "@shared/ipc";
import { cleanWords, draftOf, videoLineOf } from "@shared/line-words";
import { estimateSeconds, scriptSeconds, scriptTargetSec } from "@shared/pace";
import { committedIds } from "@shared/ready-check";
import { seriesTargetSec } from "@shared/series-guide";
import { hasVideo } from "@shared/session-steps";
import { type Stack, stackOf } from "@shared/versions";
import { wordsChangeable } from "@shared/video-fix";
import type { VideoJob } from "@shared/video-job";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Clapperboard,
  Copy,
  CopyPlus,
  Ellipsis,
  LoaderCircle,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  RotateCw,
  Trash2,
  WandSparkles,
} from "lucide-react";
import {
  type ComponentType,
  type CSSProperties,
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { lineOf, overBudgetOnCard, useBatchBudget } from "@/components/budget-bar";
import { api } from "@/lib/api";
import {
  addRefs,
  editAsNewVersion,
  pickVersion,
  requestCardFocus,
  requestChatFocus,
  startScriptDrag,
  toggleRef,
  useBoard,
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
import { useLiveWriting } from "@/lib/chat";
import { withOccurrenceKeys } from "@/lib/occurrence-keys";
import {
  type ScriptStaging,
  stagingOf,
  useHasPlace,
  useSeriesPlaces,
  useStaging,
} from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWordsOnVideo } from "@/lib/words-on-video";
import { useWorkspace } from "@/lib/workspace";
import { agentWork } from "@/lib/wow-mode";
import { BoardToast } from "./board-notice";
import { LineEditor } from "./line-editor";
import { ProductPicker } from "./product-picker";
import { ScriptsToolbar } from "./scripts-toolbar";
import { Button } from "./ui/button";
import {
  ContextMenu,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "./ui/context-menu";
import { Input } from "./ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "./ui/menu";
import { OpenedHeader } from "./video-parts";
import {
  type ListPlace,
  NUMBER_CELL,
  placeIn,
  returnToRow,
  VersionControl,
  type VideoColumn,
  VideoRow,
  VideoTable,
  WIDE_CELL,
} from "./video-table";

interface FocusRequest {
  id: string;
}

interface CardActions {
  duplicate: (ids: string[]) => void;
  variant: (id: string, direction?: string) => void;
  pin: (id: string, pinned: boolean) => void;
  remove: (id: string) => void;
  retry: (id: string) => void;
  toggleRef: (id: string) => void;
  open: (id: string) => void;
  removeMany: (ids: string[]) => void;
  pinMany: (ids: string[], pinned: boolean) => void;
  refMany: (ids: string[]) => void;
  customise: (id: string) => void;
  edit: (id: string) => void;
  setProduct: (id: string, productId: string | null) => void;
  editLine: (id: string, edit: LineEdit) => Promise<LineSaved | null | "failed">;
  removeLine: (id: string, removal: Omit<LineEdit, "text">) => Promise<boolean>;
  stageMany: (ids: string[]) => void;
}

interface LineEdit {
  index: number;
  was: string;
  text: string;
}

interface SavingLine extends LineEdit {
  at: string;
  inPlace: boolean;
  sent: boolean;
}

function isCardClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (target.closest("button, a, input, textarea, form, [data-shot-brief]")) return false;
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

const SELECTABLE_TEXT_OR_CONTROL =
  "dl, [data-staging], [data-shot-brief], button, input, textarea, form";
const NOT_EMPTY_BOARD_SPACE = "[data-card], [data-reader], button, a, input, textarea, form";

export function ScriptBoard({ sessionId }: { sessionId: string }) {
  const board = useBoard(sessionId);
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
    refMany: (ids) => {
      addRefs(sessionId, ids);
      requestChatFocus(sessionId);
    },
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
            <Bars count={5} />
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

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SharedProps {
  sessionId: string;
  overBudgetUsd: (id: string) => number | null;
  seriesProductIds: readonly string[];
  seriesTargetSec: number;
  sourceOf: (id: string) => Script | undefined;
  jobOf: (id: string) => VideoJob | null | undefined;
  refs: string[];
  actions: CardActions;
  onCardKey: (e: KeyboardEvent<HTMLElement>, id: string) => void;
  selected: string[];
  onSelectClick: (e: MouseEvent, id: string) => boolean;
  toggleSelected: (id: string) => void;
  dragProps: (
    script: Script,
    number: number,
  ) => {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onDragStart: (e: DragEvent<HTMLElement>) => void;
  };
  customiseId: string | null;
  clearCustomise: () => void;
}

function moveFocus(
  e: KeyboardEvent<HTMLElement>,
  container: Element,
  keys: { prev: string[]; next: string[] },
): boolean {
  const step = keys.next.includes(e.key) ? 1 : keys.prev.includes(e.key) ? -1 : 0;
  if (!step) return false;
  const cards = [...container.querySelectorAll<HTMLElement>("[data-video-open]")];
  const current = cards.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return false;
  e.preventDefault();
  cards[current + step]?.focus();
  return true;
}

function moveFocusInTable(e: KeyboardEvent<HTMLElement>): boolean {
  const table = e.currentTarget.closest("[data-script-table]");
  if (!table) return false;
  return moveFocus(e, table, { prev: ["ArrowUp"], next: ["ArrowDown"] });
}

const lengthOf = (script: Script, seriesTargetSec: number) =>
  script.status === "ready" ? formatSeconds(scriptSeconds(script, seriesTargetSec)) : null;

const ROW_GRID =
  "grid-cols-[2.75rem_minmax(8rem,1fr)_10rem_2.5rem] @3xl:grid-cols-[2.75rem_minmax(8rem,1fr)_7rem_10rem_2.5rem] @5xl:grid-cols-[2.75rem_minmax(10rem,3fr)_minmax(0,2fr)_7rem_10rem_2.5rem]";

const LINE_CELL = "hidden @5xl:block";

const COLUMNS: VideoColumn[] = [
  { key: "line", label: "Lời thoại", className: LINE_CELL },
  { key: "length", label: "Độ dài", className: cn(WIDE_CELL, NUMBER_CELL) },
  { key: "state" },
];

function ScriptRows({
  entries,
  numberOf,
  ...shared
}: SharedProps & {
  entries: Stack[];
  numberOf: (id: string) => number;
}) {
  return (
    <div data-script-table>
      <VideoTable label="Kịch bản" grid={ROW_GRID} columns={COLUMNS}>
        {entries.map((entry) => (
          <ScriptRow key={entry.root} entry={entry} number={numberOf(entry.top.id)} {...shared} />
        ))}
      </VideoTable>
    </div>
  );
}

function ScriptRow({ entry, number, ...shared }: SharedProps & { entry: Stack; number: number }) {
  const script = entry.top;
  const job = shared.jobOf(script.id);
  const staging = useStaging(shared.sessionId, script);
  const liveWriting = useLiveWriting(script.id);
  const writing = script.status === "writing" || liveWriting;
  const seconds = script.status === "ready" ? scriptSeconds(script, shared.seriesTargetSec) : 0;
  const firstLine = script.lines[0]?.text;
  return (
    <ContextCardMenu script={script} shared={shared}>
      <VideoRow
        script={script}
        number={number}
        data-card
        data-script-id={script.id}
        className={cn(
          "group relative",
          shared.selected.includes(script.id) && "bg-accent/60",
          script.status === "failed" && "text-muted-foreground",
        )}
        onOpen={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) shared.toggleSelected(script.id);
          else shared.actions.open(script.id);
        }}
        onClick={(e) => shared.onSelectClick(e, script.id)}
        onKeyDown={(e) => shared.onCardKey(e, script.id)}
        {...shared.dragProps(script, number)}
        marks={
          <>
            <VersionControl
              sessionId={shared.sessionId}
              script={script}
              keyOf={(member) => lengthOf(member, shared.seriesTargetSec)}
            />
            {shared.refs.includes(script.id) && <RefMark />}
            {script.pinned && <Pin className="size-3 shrink-0" aria-label="Đã ghim" />}
            <ChangeMark mark={script.mark} />
          </>
        }
      >
        <span
          {...agentWork(`script:${script.id}`, writing && "Viết kịch bản")}
          className={cn(LINE_CELL, "min-w-0 truncate text-muted-foreground", writing && "shimmer")}
        >
          {script.status === "failed" ? "Chưa viết được." : (firstLine ?? "Đang viết…")}
        </span>
        <span className={cn(WIDE_CELL, NUMBER_CELL, "text-muted-foreground")}>
          {seconds > 0 && formatSeconds(seconds)}
        </span>
        <span className="flex min-w-0 items-center justify-end gap-2.5 overflow-hidden text-xs">
          <OverBudgetPrice usd={shared.overBudgetUsd(script.id)} />
          {writing ? (
            <WorkBadge text="Đang viết" />
          ) : script.changing === "length" || script.notShortened ? (
            <ShortenBadge failed={!script.changing} />
          ) : (
            <CardBadge
              sessionId={shared.sessionId}
              scriptId={script.id}
              job={job}
              staging={staging}
            />
          )}
        </span>
        <span className="flex items-center justify-end">
          <ScriptMenu script={script} shared={shared} />
        </span>
      </VideoRow>
    </ContextCardMenu>
  );
}

function ScriptCard({
  script,
  number,
  place,
  ...shared
}: SharedProps & {
  script: Script;
  number: number;
  place: ListPlace;
}) {
  const { refs, actions, customiseId, clearCustomise } = shared;
  const job = shared.jobOf(script.id);
  const isSent = job !== undefined;
  const assets = useWorkspace().assets;
  const [prompting, setPrompting] = useState(false);
  useEffect(() => {
    if (customiseId !== script.id) return;
    setPrompting(true);
    clearCustomise();
  }, [customiseId, script.id, clearCustomise]);
  const [editing, setEditing] = useState<LineEdit | null>(null);
  const [saving, setSaving] = useState<SavingLine | null>(null);
  const [removing, setRemoving] = useState(false);
  const [seenAt, setSeenAt] = useState(script.updatedAt);
  const [revealAt, setRevealAt] = useState<string | null>(null);
  if (script.updatedAt !== seenAt) {
    setSeenAt(script.updatedAt);
    setRevealAt(saving || removing ? null : script.updatedAt);
  }
  const savedOnBoard =
    saving && (script.updatedAt !== saving.at || script.lines[saving.index]?.text !== saving.was);
  if (saving?.sent && savedOnBoard) setSaving(null);
  const reveal = revealAt !== null;
  const latestLines = useRef(script.lines);
  useEffect(() => {
    latestLines.current = script.lines;
  });
  const refocusLine = useRef<number | null>(null);

  const liveWriting = useLiveWriting(script.id);
  const writing = script.status === "writing" || liveWriting;
  const isRef = refs.includes(script.id);
  const { stacks } = useStacks(shared.sessionId);
  const writingSibling = stackOf(stacks, script.id)?.members.some(
    (member) => member.id !== script.id && member.status === "writing",
  );
  const inPlace = editsInPlace(isSent, job);
  const lineEditable = script.status === "ready" && !liveWriting && !script.changing;
  const shownLines = script.lines.map((line, i) =>
    editing?.index === i && lineEditable
      ? { ...line, text: editing.text }
      : saving?.inPlace && !savedOnBoard && saving.index === i
        ? { ...line, text: saving.text }
        : line,
  );
  const seconds = estimateSeconds(shownLines, scriptTargetSec(script, shared.seriesTargetSec));
  const words = useWordsOnVideo(shared.sessionId);
  const { error: videoError, run: runOnVideo } = useAction();
  const finishedJob = job && !inPlace && wordsChangeable(job) ? job : null;
  const videoLine = (index: number) => (finishedJob ? videoLineOf(script.lines, index) : null);
  const draftAt = (index: number) => {
    const line = videoLine(index);
    return finishedJob && line !== null ? draftOf(finishedJob, line) : undefined;
  };
  const openLine = (index: number) => {
    const was = script.lines[index]?.text;
    if (was === undefined) return;
    setRevealAt(null);
    setEditing({ index, was, text: draftAt(index)?.text ?? was });
  };
  const editOnVideo = (keyboard: boolean) => {
    const edit = editing;
    closeLine(keyboard);
    const line = edit ? videoLine(edit.index) : null;
    if (!edit || line === null) return;
    const text = cleanWords(edit.text);
    if (text && text !== cleanWords(edit.was)) {
      void runOnVideo(() => words.draftAndOpen(script.id, line, text));
    } else if (draftAt(edit.index)) {
      void runOnVideo(() =>
        api.invoke("video:draft-words", {
          sessionId: shared.sessionId,
          scriptId: script.id,
          line,
          text: "",
        }),
      );
    }
  };
  const closeLine = (keyboard: boolean) => {
    if (keyboard && editing) refocusLine.current = editing.index;
    setEditing(null);
  };
  const saveLine = async (keyboard: boolean) => {
    const edit = editing;
    closeLine(keyboard);
    if (!edit) return;
    const text = edit.text.replace(/\s+/g, " ").trim();
    if (!text || text === edit.was) return;
    const at = script.updatedAt;
    setSaving({ ...edit, text, at, inPlace, sent: false });
    const saved = await actions.editLine(script.id, { index: edit.index, was: edit.was, text });
    if (saved && saved !== "failed" && !saved.copied) {
      setSaving((current) => current && { ...current, inPlace: true, sent: true });
      return;
    }
    setSaving(null);
    if (saved !== "failed") return;
    const now = latestLines.current[edit.index]?.text;
    if (now !== undefined) setEditing({ index: edit.index, was: now, text: edit.text });
  };
  const removeLine = async () => {
    const edit = editing;
    closeLine(false);
    if (!edit) return;
    setRemoving(true);
    const removed = await actions.removeLine(script.id, { index: edit.index, was: edit.was });
    setRemoving(false);
    if (removed) return;
    const now = latestLines.current[edit.index]?.text;
    if (now !== undefined) setEditing({ index: edit.index, was: now, text: edit.text });
  };
  const undo = script.changeUndo;
  const earlier =
    undo && !undo.copy
      ? undo.lines
      : undo?.copy && script.brief.kind === "copy"
        ? shared.sourceOf(script.brief.sourceId)?.lines
        : undefined;
  const rewrote = (i: number) =>
    Boolean(
      earlier &&
        earlier.length === script.lines.length &&
        earlier[i]?.text !== script.lines[i]?.text,
    );
  const speaker = (line: Script["lines"][number]) =>
    assets.find((a) => a.id === line.characterId)?.name ?? line.speaker;

  return (
    <ContextCardMenu script={script} shared={shared}>
      <article
        data-reader={script.id}
        {...agentWork(`script:${script.id}`, writing && "Viết kịch bản")}
        className="group relative flex min-h-full flex-col"
        {...shared.dragProps(script, number)}
      >
        <OpenedHeader
          sessionId={shared.sessionId}
          script={script}
          number={number}
          place={place}
          current="scripts"
          previousLabel="Kịch bản trước"
          nextLabel="Kịch bản sau"
          marks={
            <span className="flex shrink-0 items-center gap-1.5 self-center text-xs text-muted-foreground">
              <VersionControl
                sessionId={shared.sessionId}
                script={script}
                keyOf={(member) => lengthOf(member, shared.seriesTargetSec)}
                onPick={(member) => place.show(member.id)}
              />
              <ChangeMark mark={script.mark} />
              {isRef && <RefMark />}
              {script.pinned && <Pin className="size-3 shrink-0" aria-label="Đã ghim" />}
            </span>
          }
          menu={<ScriptMenu script={script} shared={shared} />}
        >
          {writingSibling && <WorkBadge text="Đang viết bản mới" />}
          <OverBudgetPrice usd={shared.overBudgetUsd(script.id)} />
          {(script.changing === "length" || script.notShortened) && (
            <ShortenBadge failed={!script.changing} />
          )}
          <ScriptsToolbar sessionId={shared.sessionId} only={script.id} />
        </OpenedHeader>
        <div className="flex flex-1 flex-col px-6 pt-1 pb-8">
          {script.lines.length > 0 ? (
            <div className="relative mt-3">
              <dl
                key={revealAt ?? "quiet"}
                className={cn(
                  "grid cursor-text grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 leading-relaxed transition-opacity",
                  writing && "opacity-45",
                )}
                data-selectable
              >
                {withOccurrenceKeys(shownLines, (line) => line.text).map(
                  ({ item: line, key }, i) => {
                    const style: CSSProperties | undefined = reveal
                      ? { animationDelay: `${i * 70}ms` }
                      : undefined;
                    return (
                      <Fragment key={editing?.index === i ? `editing-${i}` : key}>
                        <dt
                          className={cn("text-muted-foreground", reveal && "line-in")}
                          style={style}
                        >
                          {speaker(line)}
                        </dt>
                        <dd className={cn(reveal && "line-in")} style={style}>
                          {editing?.index === i && lineEditable ? (
                            <LineEditor
                              label={`Lời thoại ${i + 1}`}
                              initial={editing.text}
                              note={
                                inPlace
                                  ? undefined
                                  : "Đã có video nên thay đổi lưu thành bản mới. Video cũ giữ nguyên."
                              }
                              onChange={(text) =>
                                setEditing((current) => current && { ...current, text })
                              }
                              onSave={(keyboard) => void saveLine(keyboard)}
                              onCancel={() => closeLine(true)}
                              onRemove={
                                script.lines.length > 1 ? () => void removeLine() : undefined
                              }
                              onVideo={videoLine(i) !== null ? editOnVideo : undefined}
                            />
                          ) : (
                            <>
                              <LineText
                                text={line.text}
                                highlighted={rewrote(i)}
                                editable={lineEditable && !saving && !removing && !editing}
                                focusOnMount={refocusLine}
                                index={i}
                                onOpen={() => openLine(i)}
                              />
                              {draftAt(i) && (
                                <Button
                                  variant="ghost-muted"
                                  size="xs"
                                  className="-ml-1.5"
                                  onClick={() => words.openScene(script.id, videoLine(i) as number)}
                                >
                                  Chờ làm lại
                                </Button>
                              )}
                            </>
                          )}
                        </dd>
                      </Fragment>
                    );
                  },
                )}
              </dl>
              {writing && (
                <div className="shimmer pointer-events-none absolute inset-0 rounded-md" />
              )}
              {videoError && (
                <p className="mt-2 text-xs text-destructive-foreground">{videoError}</p>
              )}
            </div>
          ) : writing ? (
            <Bars count={5} className="mt-4" />
          ) : (
            <div className="mt-3 flex items-center gap-2 text-muted-foreground">
              Chưa viết được.
              <Button variant="outline" size="xs" onClick={() => actions.retry(script.id)}>
                <RotateCw />
                Thử lại
              </Button>
            </div>
          )}

          <footer className="mt-auto flex min-h-7 items-end gap-2 pt-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              {(script.lines.length > 0 || script.changing) && (
                <ProductPicker
                  script={script}
                  seriesProductIds={shared.seriesProductIds}
                  disabled={script.status !== "ready"}
                  onPick={(productId) => actions.setProduct(script.id, productId)}
                />
              )}
              {seconds > 0 && (
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {formatSeconds(seconds)}
                </span>
              )}
            </div>
            <div
              className={cn(
                "flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
                prompting && "opacity-100",
              )}
            >
              {isSent && (
                <IconAction label="Sửa" onClick={() => actions.edit(script.id)}>
                  <Pencil />
                </IconAction>
              )}
              {script.status === "ready" && (
                <>
                  <IconAction label="Nhân bản" onClick={() => actions.duplicate([script.id])}>
                    <Copy />
                  </IconAction>
                  <IconAction label="Tạo biến thể" onClick={() => actions.variant(script.id)}>
                    <CopyPlus />
                  </IconAction>
                  <IconAction
                    label="Tùy chỉnh"
                    pressed={prompting}
                    onClick={() => setPrompting(!prompting)}
                  >
                    <WandSparkles />
                  </IconAction>
                </>
              )}
              <RefAction script={script} isRef={isRef} actions={actions} />
              <PinAction script={script} actions={actions} />
              <IconAction label="Xóa" onClick={() => actions.remove(script.id)}>
                <Trash2 />
              </IconAction>
            </div>
          </footer>

          {prompting && (
            <VariantForm
              onSubmit={(direction) => {
                actions.variant(script.id, direction);
                setPrompting(false);
              }}
              onCancel={() => setPrompting(false)}
            />
          )}
        </div>
      </article>
    </ContextCardMenu>
  );
}

function ContextCardMenu({
  script,
  shared,
  children,
}: {
  script: Script;
  shared: SharedProps;
  children: ReactElement;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuPopup>
        <CardMenuItems script={script} shared={shared} Separator={ContextMenuSeparator} />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function ScriptMenu({ script, shared }: { script: Script; shared: SharedProps }) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="icon-sm" aria-label="Thêm" />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        <CardMenuItems script={script} shared={shared} Separator={MenuSeparator} />
      </MenuPopup>
    </Menu>
  );
}

function CardMenuItems({
  script,
  shared,
  Separator,
}: {
  script: Script;
  shared: SharedProps;
  Separator: ComponentType;
}) {
  const { refs, actions, selected } = shared;
  const group = selected.length > 1 && selected.includes(script.id) ? selected : null;
  const isSent = shared.jobOf(script.id) !== undefined;
  const toStage = useStageable(shared.sessionId, group ?? [script.id]);

  return group ? (
    <>
      <MenuItem onClick={() => actions.refMany(group)}>
        <MessageSquarePlus />
        Nhắc {group.length} kịch bản trong chat
      </MenuItem>
      {toStage.length > 0 && (
        <MenuItem onClick={() => actions.stageMany(toStage)}>
          <Clapperboard />
          Dàn dựng {toStage.length} kịch bản
        </MenuItem>
      )}
      <GroupDuplicateItem ids={group} shared={shared} />
      <GroupPinItem ids={group} shared={shared} />
      <Separator />
      <MenuItem destructive onClick={() => actions.removeMany(group)}>
        <Trash2 />
        Xóa {group.length} kịch bản
      </MenuItem>
    </>
  ) : (
    <>
      {toStage.length > 0 && (
        <MenuItem onClick={() => actions.stageMany(toStage)}>
          <Clapperboard />
          Dàn dựng
        </MenuItem>
      )}
      {isSent && (
        <MenuItem onClick={() => actions.edit(script.id)}>
          <Pencil />
          Sửa
        </MenuItem>
      )}
      {script.status === "ready" && (
        <>
          <MenuItem onClick={() => actions.duplicate([script.id])}>
            <Copy />
            Nhân bản
          </MenuItem>
          <MenuItem onClick={() => actions.variant(script.id)}>
            <CopyPlus />
            Tạo biến thể
          </MenuItem>
          <MenuItem onClick={() => actions.customise(script.id)}>
            <WandSparkles />
            Tùy chỉnh
          </MenuItem>
        </>
      )}
      {script.status === "failed" && (
        <MenuItem onClick={() => actions.retry(script.id)}>
          <RotateCw />
          Thử lại
        </MenuItem>
      )}
      <Separator />
      <MenuItem onClick={() => actions.toggleRef(script.id)}>
        {refs.includes(script.id) ? <MessageSquare /> : <MessageSquarePlus />}
        {refs.includes(script.id) ? "Bỏ nhắc trong chat" : "Nhắc trong chat"}
      </MenuItem>
      <MenuItem onClick={() => actions.pin(script.id, !script.pinned)}>
        {script.pinned ? <PinOff /> : <Pin />}
        {script.pinned ? "Bỏ ghim" : "Ghim"}
      </MenuItem>
      <Separator />
      <MenuItem destructive onClick={() => actions.remove(script.id)}>
        <Trash2 />
        Xóa
      </MenuItem>
    </>
  );
}

function GroupDuplicateItem({ ids, shared }: { ids: string[]; shared: SharedProps }) {
  const ready = ids.filter((id) => shared.sourceOf(id)?.status === "ready");
  if (!ready.length) return null;
  return (
    <MenuItem onClick={() => shared.actions.duplicate(ready)}>
      <Copy />
      Nhân bản {ready.length} kịch bản
    </MenuItem>
  );
}

function GroupPinItem({ ids, shared }: { ids: string[]; shared: SharedProps }) {
  const board = useBoard(shared.sessionId);
  const allPinned = ids.every((id) => board?.scripts.find((s) => s.id === id)?.pinned);
  return (
    <MenuItem onClick={() => shared.actions.pinMany(ids, !allPinned)}>
      {allPinned ? <PinOff /> : <Pin />}
      {allPinned ? `Bỏ ghim ${ids.length} kịch bản` : `Ghim ${ids.length} kịch bản`}
    </MenuItem>
  );
}

function VariantForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (direction: string) => void;
  onCancel: () => void;
}) {
  const [direction, setDirection] = useState("");
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(direction);
      }}
    >
      <Input
        autoFocus
        size="sm"
        value={direction}
        placeholder="Bản mới khác bản này thế nào?"
        aria-label="Hướng của biến thể"
        onChange={(e) => setDirection(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <Button type="submit" variant="outline" size="sm">
        Tạo
      </Button>
    </form>
  );
}

function RefMark() {
  return (
    <MessageSquare className="size-3 shrink-0 text-foreground" aria-label="Đang nhắc trong chat" />
  );
}

function useStageable(sessionId: string, ids: string[]): string[] {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const places = useSeriesPlaces(sessionId);
  if (!board || !jobs) return [];
  return ids.filter((id) => {
    const script = board.scripts.find((s) => s.id === id);
    return script && stagingOf(jobs.jobs.get(id), script, places).canStage;
  });
}

const STAGING_LINK: Partial<Record<ScriptStaging["status"], string>> = {
  staging: "Đang dàn dựng",
  ready: "Đã dàn dựng",
  outdated: "Dàn dựng cũ",
  failed: "Lỗi dàn dựng",
};

const STAGING_OPENS_VIDEO: ReadonlySet<ScriptStaging["status"]> = new Set(["ready", "outdated"]);

function CardBadge({
  sessionId,
  scriptId,
  job,
  staging,
}: {
  sessionId: string;
  scriptId: string;
  job: VideoJob | null | undefined;
  staging: ScriptStaging;
}) {
  const label = STAGING_LINK[staging.status];
  if (label) {
    return (
      <Link
        to="/sessions/$sessionId/staging"
        params={{ sessionId }}
        search={STAGING_OPENS_VIDEO.has(staging.status) ? { video: scriptId } : {}}
        className={cn(
          "flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground hover:text-foreground",
          staging.status === "failed" && "text-destructive-foreground",
        )}
      >
        {staging.status === "staging" && <LoaderCircle className="size-3 animate-spin" />}
        {label}
      </Link>
    );
  }
  return job === undefined ? null : (
    <SentBadge sessionId={sessionId} scriptId={scriptId} job={job} />
  );
}

function WorkBadge({ text, failed }: { text: string; failed?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground",
        failed && "text-destructive-foreground",
      )}
    >
      {!failed && <LoaderCircle className="size-3 animate-spin" />}
      {text}
    </span>
  );
}

function ShortenBadge({ failed }: { failed: boolean }) {
  return <WorkBadge text={failed ? "Chưa rút gọn được" : "Đang rút gọn"} failed={failed} />;
}

function SentBadge({
  sessionId,
  scriptId,
  job,
}: {
  sessionId: string;
  scriptId: string;
  job: VideoJob | null;
}) {
  const label =
    !job || job.status === "idle"
      ? "Chờ tạo"
      : hasVideo(job)
        ? "Có video"
        : job.status === "review"
          ? "Chờ xem cảnh chính"
          : job.status === "stopped"
            ? "Video đã dừng"
            : job.status === "failed"
              ? "Video lỗi"
              : "Đang tạo video";
  return (
    <Link
      to="/sessions/$sessionId/videos"
      params={{ sessionId }}
      search={{ video: scriptId }}
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-2xs font-medium whitespace-nowrap text-muted-foreground hover:text-foreground",
        job?.status === "failed" && "text-destructive-foreground",
      )}
    >
      <Clapperboard className="size-3" />
      {label}
    </Link>
  );
}

function OverBudgetPrice({ usd }: { usd: number | null }) {
  if (usd === null) return null;
  return <span className="whitespace-nowrap text-destructive-foreground">{formatCost(usd)}</span>;
}

function ChangeMark({ mark }: { mark: Script["mark"] }) {
  if (!mark) return null;
  return (
    <span className="text-xs whitespace-nowrap text-muted-foreground">
      {mark === "new" ? "Mới" : "Vừa sửa"}
    </span>
  );
}

function IconAction({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost-muted"
      size="icon-sm"
      className="relative"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      data-pressed={pressed || undefined}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function RefAction({
  script,
  isRef,
  actions,
}: {
  script: Script;
  isRef: boolean;
  actions: CardActions;
}) {
  return (
    <IconAction
      label={isRef ? "Bỏ nhắc trong chat" : "Nhắc trong chat"}
      pressed={isRef}
      onClick={() => actions.toggleRef(script.id)}
    >
      {isRef ? <MessageSquare /> : <MessageSquarePlus />}
    </IconAction>
  );
}

function PinAction({ script, actions }: { script: Script; actions: CardActions }) {
  return (
    <IconAction
      label={script.pinned ? "Bỏ ghim" : "Ghim"}
      onClick={() => actions.pin(script.id, !script.pinned)}
    >
      {script.pinned ? <PinOff /> : <Pin />}
    </IconAction>
  );
}

function LineText({
  text,
  highlighted,
  editable,
  index,
  focusOnMount,
  onOpen,
}: {
  text: string;
  highlighted: boolean;
  editable: boolean;
  index: number;
  focusOnMount: RefObject<number | null>;
  onOpen: () => void;
}) {
  if (!editable) {
    return (
      <span className={cn(highlighted && "-mx-1 block rounded-sm bg-accent px-1")}>{text}</span>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a button would stop the line from being selected for copying
    <span
      role="button"
      tabIndex={0}
      ref={(el) => {
        if (el && focusOnMount.current === index) {
          focusOnMount.current = null;
          el.focus();
        }
      }}
      className={cn(
        "group/line -mx-1 block cursor-text rounded-sm px-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        highlighted ? "bg-accent" : "hover:bg-accent/40",
      )}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (window.getSelection()?.toString()) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        onOpen();
      }}
    >
      {text}
      <Pencil
        className="ml-1.5 inline size-3 align-baseline text-muted-foreground/70 opacity-0 transition-opacity group-hover/line:opacity-100 group-focus-visible/line:opacity-100"
        aria-hidden
      />
    </span>
  );
}

const PLACEHOLDER_BAR_WIDTHS = ["w-2/3", "w-full", "w-5/6", "w-11/12", "w-3/4", "w-4/5"] as const;

function Bars({ count, className }: { count: 1 | 2 | 3 | 4 | 5 | 6; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} role="status" aria-label="Đang viết">
      {PLACEHOLDER_BAR_WIDTHS.slice(0, count).map((width) => (
        <div key={width} className={cn("shimmer h-3 rounded bg-muted", width)} />
      ))}
    </div>
  );
}
