import { daysUntilPacked } from "@shared/archive";
import { boardOrder } from "@shared/board";
import type { Series, Session } from "@shared/ipc";
import { directionText } from "@shared/series-guide";
import { sessionLabel } from "@shared/session-name";
import { type SidebarGroupKey, sidebarGroups } from "@shared/sidebar-groups";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  Check,
  Ellipsis,
  Folder,
  LoaderCircle,
  type LucideIcon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import { type CSSProperties, Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCreateActions } from "@/lib/actions";
import { api } from "@/lib/api";
import { useBoard } from "@/lib/board";
import { useVideosBeingMade } from "@/lib/making-videos";
import { requestSeriesFocus } from "@/lib/series-focus";
import { cn } from "@/lib/utils";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { ArchiveSessionDialog } from "./archive-session-dialog";
import { ArchivedGroup } from "./archived-group";
import { DeleteSeriesDialog } from "./delete-series-dialog";
import { DeleteSessionDialog } from "./delete-session-dialog";
import { Button } from "./ui/button";
import {
  ContextMenu,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "./ui/context-menu";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

const VISIBLE_SESSIONS = 3;
const OLDER_FOLDS_ABOVE = 6;
const VISIBLE_OLDER = 5;

const GROUP_LABEL: Record<SidebarGroupKey, string> = {
  pinned: "Đã ghim",
  making: "Đang làm",
  today: "Hôm nay",
  week: "Tuần này",
  older: "Cũ hơn",
  done: "Đã xong",
};

const MUTED_TOGGLE =
  "px-2.5 py-2 text-left text-sidebar-muted-foreground hover:text-sidebar-foreground";

function pinnedFirst<T extends { pinnedAt?: string }>(items: T[]): T[] {
  return [...items.filter((i) => i.pinnedAt), ...items.filter((i) => !i.pinnedAt)];
}

function useOpenSeriesId(sessions: readonly Session[]): {
  pageSeriesId: string | undefined;
  openSeriesId: string | undefined;
} {
  const params = useParams({ strict: false }) as { seriesId?: string; sessionId?: string };
  const fromSession = sessions.find((s) => s.id === params.sessionId)?.seriesId;
  return { pageSeriesId: params.seriesId, openSeriesId: params.seriesId ?? fromSession };
}

export function Sidebar() {
  const workspace = useWorkspace();
  const { createSeries } = useCreateActions();
  const making = useVideosBeingMade();
  const [olderShown, setOlderShown] = useState(false);
  const { pageSeriesId, openSeriesId } = useOpenSeriesId(workspace.sessions);
  const seriesMaking = new Set(
    workspace.sessions.filter((s) => making[s.id]).map((s) => s.seriesId),
  );
  const groups = sidebarGroups({
    series: workspace.series,
    sessions: workspace.sessions,
    making: seriesMaking,
    now: new Date(),
  });

  const row = (series: Series) => (
    <SeriesRow
      key={series.id}
      series={series}
      sessions={workspace.sessions.filter((s) => s.seriesId === series.id)}
      making={seriesMaking.has(series.id)}
      selected={pageSeriesId === series.id}
      open={openSeriesId === series.id}
    />
  );

  return (
    <div className="flex flex-col gap-1 px-1 py-2">
      <button
        type="button"
        className="flex h-8 cursor-pointer items-center gap-2.5 rounded-[var(--control-radius)] px-2.5 font-medium hover:bg-sidebar-row-hover"
        onClick={createSeries}
      >
        <Plus className="size-4 text-sidebar-muted-foreground" />
        Tạo series
      </button>

      {workspace.series.length === 0 && (
        <p className="px-2.5 pt-4 text-sidebar-muted-foreground">Chưa có series.</p>
      )}
      {groups.map(({ key, series }) => {
        if (key === "done") {
          return (
            <div key={key} className="pt-3">
              <ArchivedGroup
                storageKey="done-series-open"
                label={`${GROUP_LABEL.done} ${series.length}`}
                className={MUTED_TOGGLE}
              >
                {series.map(row)}
              </ArchivedGroup>
            </div>
          );
        }
        const folds = key === "older" && series.length > OLDER_FOLDS_ABOVE;
        const shown = folds && !olderShown ? series.slice(0, VISIBLE_OLDER) : series;
        return (
          <Fragment key={key}>
            <div className="px-2.5 pt-4 pb-1 text-xs text-sidebar-muted-foreground">
              {GROUP_LABEL[key]}
            </div>
            {shown.map(row)}
            {folds && (
              <button
                type="button"
                className={MUTED_TOGGLE}
                onClick={() => setOlderShown(!olderShown)}
              >
                {olderShown ? "Thu gọn" : "Xem thêm"}
              </button>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

type RowAction =
  | { label: string; icon: LucideIcon; onClick: () => void; destructive?: boolean }
  | "separator";

function labelBefore(actions: RowAction[], index: number): string {
  const previous = actions[index - 1];
  return previous && previous !== "separator" ? previous.label : "start";
}

function RowActionItems({ actions }: { actions: RowAction[] }) {
  return actions.map((action, i) =>
    action === "separator" ? (
      <ContextMenuSeparator key={`separator-after-${labelBefore(actions, i)}`} />
    ) : (
      <MenuItem key={action.label} destructive={action.destructive} onClick={action.onClick}>
        <action.icon />
        {action.label}
      </MenuItem>
    ),
  );
}

async function setPinned(kind: "series" | "session", id: string, pinned: boolean) {
  await api.invoke(kind === "series" ? "series:update" : "session:update", { id, pinned });
  await refreshWorkspace();
}

async function setDone(id: string, done: boolean) {
  await api.invoke("series:update", { id, done });
  await refreshWorkspace();
}

async function restoreSession(id: string) {
  await api.invoke("session:update", { id, archived: false });
  await refreshWorkspace();
}

function seriesActions(series: Series, remove: () => void): RowAction[] {
  const deleteAction: RowAction = {
    label: "Xóa",
    icon: Trash2,
    destructive: true,
    onClick: remove,
  };
  if (series.doneAt) {
    return [
      { label: "Mở lại", icon: Undo2, onClick: () => setDone(series.id, false) },
      "separator",
      deleteAction,
    ];
  }
  const pinned = Boolean(series.pinnedAt);
  return [
    {
      label: pinned ? "Bỏ ghim" : "Ghim",
      icon: pinned ? PinOff : Pin,
      onClick: () => setPinned("series", series.id, !pinned),
    },
    { label: "Xong", icon: Check, onClick: () => setDone(series.id, true) },
    "separator",
    deleteAction,
  ];
}

function SeriesRow({
  series,
  sessions,
  making,
  selected,
  open,
}: {
  series: Series;
  sessions: Session[];
  making: boolean;
  selected: boolean;
  open: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const pinned = Boolean(series.pinnedAt);
  const done = Boolean(series.doneAt);
  const menuShown = menuOpen || contextOpen;
  const actions = seriesActions(series, () => setDeleting(true));
  const create = () => {
    requestSeriesFocus(series.id);
    void navigate({ to: "/series/$seriesId", params: { seriesId: series.id } });
  };

  return (
    <div>
      <ContextMenu onOpenChange={setContextOpen}>
        <ContextMenuTrigger
          className={cn(
            "group relative flex items-center rounded-[var(--control-radius)]",
            selected ? "bg-sidebar-row-selected" : "hover:bg-sidebar-row-hover",
            open && "font-medium",
            menuShown && "bg-sidebar-row-hover",
          )}
        >
          <Tooltip disabled={menuShown}>
            <TooltipTrigger
              delay={600}
              render={
                <Link
                  to="/series/$seriesId"
                  params={{ seriesId: series.id }}
                  className="flex min-h-8 min-w-0 flex-1 items-center"
                />
              }
            >
              <span className="mx-2.5 my-1.5 min-w-0 flex-1">
                <span className="line-clamp-2 [overflow-wrap:anywhere]">{series.name}</span>
              </span>
              {(pinned || making) && (
                <span
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 pr-2.5 group-focus-within:invisible group-hover:invisible",
                    menuShown && "invisible",
                  )}
                >
                  {making && <MakingVideos />}
                  {pinned && (
                    <Pin aria-label="Đã ghim" className="size-3.5 text-sidebar-muted-foreground" />
                  )}
                </span>
              )}
            </TooltipTrigger>
            <SeriesCard series={series} sessionCount={sessions.length} />
          </Tooltip>
          <div
            className={cn(
              "pointer-events-none absolute inset-y-0 right-0 flex items-center gap-0.5 rounded-r-[var(--control-radius)] pr-1 pl-1.5 opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
              selected && !menuShown
                ? "bg-sidebar-row-selected shadow-[-14px_0_10px_-2px_var(--sidebar-row-selected)]"
                : "bg-sidebar-row-hover shadow-[-14px_0_10px_-2px_var(--sidebar-row-hover)]",
              menuShown && "pointer-events-auto opacity-100",
            )}
          >
            <Menu open={menuOpen} onOpenChange={setMenuOpen}>
              <MenuTrigger
                render={
                  <Button
                    variant="ghost-muted"
                    size="icon-xs"
                    aria-label={`Tùy chọn ${series.name}`}
                    title="Tùy chọn"
                  />
                }
              >
                <Ellipsis />
              </MenuTrigger>
              <MenuPopup align="start">
                <RowActionItems actions={actions} />
              </MenuPopup>
            </Menu>
            {!done && (
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={`Tạo video cho ${series.name}`}
                title="Tạo video"
                onClick={create}
              >
                <Plus />
              </Button>
            )}
            <Button
              variant="ghost-muted"
              size="xs"
              className="font-normal"
              onClick={() => setDone(series.id, !done)}
            >
              {done ? <Undo2 /> : <Check />}
              {done ? "Mở lại" : "Xong"}
            </Button>
          </div>
        </ContextMenuTrigger>
        <ContextMenuPopup>
          <RowActionItems actions={actions} />
        </ContextMenuPopup>
      </ContextMenu>
      <DeleteSeriesDialog series={series} open={deleting} onOpenChange={setDeleting} />
      {open && sessions.length > 1 && <SeriesSessions sessions={sessions} storageKey={series.id} />}
    </div>
  );
}

function SeriesSessions({ sessions, storageKey }: { sessions: Session[]; storageKey: string }) {
  const [showAll, setShowAll] = useState(false);
  const active = pinnedFirst(sessions.filter((s) => !s.archivedAt));
  const archived = sessions.filter((s) => s.archivedAt);
  const visible = showAll ? active : active.slice(0, VISIBLE_SESSIONS);
  return (
    <div className="mb-2 ml-3 flex flex-col gap-px">
      {visible.map((session) => (
        <SessionRow key={session.id} session={session} />
      ))}
      {active.length > VISIBLE_SESSIONS && (
        <button type="button" className={MUTED_TOGGLE} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Thu gọn" : "Xem thêm"}
        </button>
      )}
      {archived.length > 0 && (
        <ArchivedGroup storageKey={`archived-open:${storageKey}`} className={MUTED_TOGGLE}>
          {archived.map((session) => (
            <SessionRow key={session.id} session={session} />
          ))}
        </ArchivedGroup>
      )}
    </div>
  );
}

function SeriesCard({ series, sessionCount }: { series: Series; sessionCount: number }) {
  const direction = directionText(series);
  return (
    <TooltipPopup className="flex w-72 flex-col gap-1.5">
      <div className="font-medium [overflow-wrap:anywhere]">{series.name}</div>
      {direction && (
        <p className="line-clamp-4 leading-relaxed whitespace-pre-line text-muted-foreground">
          {direction}
        </p>
      )}
      <div className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
        <Folder className="size-3.5" />
        {sessionCount > 0 ? `${sessionCount} video` : "Chưa có video"}
      </div>
    </TooltipPopup>
  );
}

function SessionRow({ session }: { session: Session }) {
  const [renaming, setRenaming] = useState(false);
  const renameAfterMenu = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pinned = Boolean(session.pinnedAt);
  const making = Boolean(useVideosBeingMade()[session.id]);
  const daysLeft = daysUntilPacked(session, Date.now());
  const label = useSessionLabel(session);
  const remove: RowAction = {
    label: "Xóa",
    icon: Trash2,
    destructive: true,
    onClick: () => setDeleting(true),
  };

  const archivedActions: RowAction[] = [
    { label: "Khôi phục", icon: ArchiveRestore, onClick: () => restoreSession(session.id) },
    "separator",
    remove,
  ];

  const activeActions: RowAction[] = [
    {
      label: "Đổi tên",
      icon: Pencil,
      onClick: () => {
        renameAfterMenu.current = true;
      },
    },
    {
      label: pinned ? "Bỏ ghim" : "Ghim",
      icon: pinned ? PinOff : Pin,
      onClick: () => setPinned("session", session.id, !pinned),
    },
    { label: "Lưu trữ", icon: Archive, onClick: () => setArchiving(true) },
    "separator",
    remove,
  ];
  const actions = session.archivedAt ? archivedActions : activeActions;

  return (
    <Fragment>
      {renaming ? (
        <RenameInput session={session} onDone={() => setRenaming(false)} />
      ) : (
        <ContextMenu
          onOpenChange={setMenuOpen}
          onOpenChangeComplete={(open) => {
            if (!open && renameAfterMenu.current) {
              renameAfterMenu.current = false;
              setRenaming(true);
            }
          }}
        >
          <ContextMenuTrigger
            render={
              <Link
                to="/sessions/$sessionId"
                params={{ sessionId: session.id }}
                className={cn(
                  "group/session flex items-center gap-2 rounded-[var(--control-radius)] px-2.5 py-2 hover:bg-sidebar-row-hover [&.active]:bg-sidebar-row-selected",
                  menuOpen && "bg-sidebar-row-hover",
                )}
                activeOptions={{ exact: false }}
                onDoubleClick={() => setRenaming(true)}
              />
            }
          >
            <ScrollingName name={label} />
            {pinned && (
              <Pin
                aria-label="Đã ghim"
                className="size-3.5 shrink-0 text-sidebar-muted-foreground"
              />
            )}
            {making && <MakingVideos />}
            {daysLeft !== null && daysLeft > 0 && (
              <span className="shrink-0 text-xs text-sidebar-muted-foreground">
                còn {daysLeft} ngày
              </span>
            )}
          </ContextMenuTrigger>
          <ContextMenuPopup finalFocus={false}>
            <RowActionItems actions={actions} />
          </ContextMenuPopup>
        </ContextMenu>
      )}
      <DeleteSessionDialog session={session} open={deleting} onOpenChange={setDeleting} />
      <ArchiveSessionDialog session={session} open={archiving} onOpenChange={setArchiving} />
    </Fragment>
  );
}

function useSessionLabel(session: Session): string {
  const board = useBoard(session.id);
  const titles = board ? boardOrder(board.scripts).map((s) => s.title) : [];
  return sessionLabel(session.name, titles);
}

function MakingVideos() {
  return (
    <LoaderCircle
      aria-label="Đang tạo video"
      className="size-3 shrink-0 animate-spin text-muted-foreground"
    />
  );
}

const READING_SPEED_PX_PER_S = 25;
const SHORTEST_GLIDE_MS = 1500;
const LONGEST_GLIDE_MS = 14000;

const glideDurationMs = (distancePx: number) =>
  Math.min(
    LONGEST_GLIDE_MS,
    Math.max(SHORTEST_GLIDE_MS, (distancePx / READING_SPEED_PX_PER_S) * 1000),
  );

function ScrollingName({ name }: { name: string }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useLayoutEffect(() => {
    const measure = () => {
      if (outer.current && inner.current) {
        setOverflow(Math.max(0, inner.current.scrollWidth - outer.current.clientWidth));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, []);

  const shift = overflow;
  const style = {
    "--shift": `-${shift}px`,
    "--dur": `${glideDurationMs(shift)}ms`,
  } as CSSProperties;

  return (
    <span
      ref={outer}
      className={cn(
        "scrolling-name min-w-0 flex-1 overflow-hidden whitespace-nowrap",
        overflow > 0 && "is-overflowing",
      )}
      style={style}
    >
      <span ref={inner} className="inline-block">
        {name}
      </span>
    </span>
  );
}

function RenameInput({ session, onDone }: { session: Session; onDone: () => void }) {
  const [value, setValue] = useState(session.name);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focusOnceReplacedRowIsGone = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(focusOnceReplacedRowIsGone);
  }, []);

  const finish = async (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = value.trim();
    try {
      if (save && name && name !== session.name) {
        await api.invoke("session:update", { id: session.id, name });
        await refreshWorkspace();
      }
    } catch (error) {
      console.error(error);
    } finally {
      onDone();
    }
  };

  return (
    <input
      ref={input}
      aria-label="Tên video"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      className="h-9 rounded-[var(--control-radius)] bg-sidebar-row-selected px-2.5 outline-none ring-1 ring-ring"
    />
  );
}
