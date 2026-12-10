import { daysUntilPacked } from "@shared/archive";
import type { Series, Session } from "@shared/ipc";
import { sessionLabel } from "@shared/session-name";
import { sidebarLists } from "@shared/sidebar-groups";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Ellipsis,
  LoaderCircle,
  type LucideIcon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  SquareArrowOutUpRight,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  type CSSProperties,
  cloneElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useCreateActions } from "@/lib/actions";
import { api } from "@/lib/api";
import { useVideosBeingMade } from "@/lib/making-videos";
import { requestSeriesFocus } from "@/lib/series-focus";
import { useScriptTitles } from "@/lib/session-label";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { ArchiveSessionDialog } from "./archive-session-dialog";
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

const ROWS_PER_PAGE = 30;

export function Sidebar() {
  const workspace = useWorkspace();
  const { createSeries } = useCreateActions();
  const [doneView, setDoneView] = useState(false);
  const { pinned, recent, done } = sidebarLists(workspace);
  const seriesName = (session: Session) =>
    workspace.series.find((s) => s.id === session.seriesId)?.name ?? "";
  const sessionRow = (session: Session) => (
    <SessionRow key={session.id} session={session} seriesName={seriesName(session)} />
  );
  const showingDone = doneView && done.length > 0;

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-1 px-1 py-2">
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
        {showingDone ? (
          <>
            <GroupHeading>Đã xong</GroupHeading>
            <EndlessList key="done" items={done} render={sessionRow} />
          </>
        ) : (
          <>
            {pinned.length > 0 && (
              <>
                <GroupHeading>Đã ghim</GroupHeading>
                {pinned.map(sessionRow)}
                {recent.length > 0 && <GroupHeading>Gần đây</GroupHeading>}
              </>
            )}
            {pinned.length === 0 && <div className="h-3" />}
            <EndlessList
              key="recent"
              items={recent}
              render={(row) =>
                row.kind === "session" ? (
                  sessionRow(row.session)
                ) : (
                  <EmptySeriesRow key={row.series.id} series={row.series} />
                )
              }
            />
          </>
        )}
      </div>
      {done.length > 0 && (
        <div className="sticky bottom-0 bg-sidebar px-1 pb-2">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-2 text-left text-sidebar-muted-foreground hover:text-sidebar-foreground"
            onClick={() => setDoneView(!showingDone)}
          >
            {showingDone ? (
              <>
                <ArrowLeft className="size-3.5" />
                Quay lại
              </>
            ) : (
              `Đã xong ${done.length}`
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-4 pb-1 text-xs text-sidebar-muted-foreground">{children}</div>;
}

function EndlessList<T>({
  items,
  render,
}: {
  items: readonly T[];
  render: (item: T) => ReactNode;
}) {
  const [count, setCount] = useState(ROWS_PER_PAGE);
  const watchEnd = useCallback((sentinel: HTMLDivElement | null) => {
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setCount((c) => c + ROWS_PER_PAGE);
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {items.slice(0, count).map(render)}
      {count < items.length && <div key={count} ref={watchEnd} className="h-px" />}
    </>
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

async function updateSession(id: string, change: SessionChange) {
  await api.invoke("session:update", { id, ...change });
  await refreshWorkspace();
}

function SidebarRow({
  name,
  selected,
  link,
  marks,
  tooltip,
  actions,
  onMenuClosed,
}: {
  name: string;
  selected: boolean;
  link: ReactElement;
  marks?: ReactNode;
  tooltip?: ReactNode;
  actions: RowAction[];
  onMenuClosed?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const menuShown = menuOpen || contextOpen;
  const closed = (open: boolean) => {
    if (!open) onMenuClosed?.();
  };
  const content = (
    <>
      <ScrollingName name={name} />
      {marks && (
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 group-focus-within:invisible group-hover:invisible",
            menuShown && "invisible",
          )}
        >
          {marks}
        </span>
      )}
    </>
  );

  return (
    <ContextMenu onOpenChange={setContextOpen} onOpenChangeComplete={closed}>
      <ContextMenuTrigger
        className={cn(
          "group group/session relative flex items-center rounded-[var(--control-radius)]",
          selected ? "bg-sidebar-row-selected" : "hover:bg-sidebar-row-hover",
          menuShown && "bg-sidebar-row-hover",
        )}
      >
        {tooltip ? (
          <Tooltip disabled={menuShown}>
            <TooltipTrigger delay={600} render={link}>
              {content}
            </TooltipTrigger>
            {tooltip}
          </Tooltip>
        ) : (
          cloneElement(link, undefined, content)
        )}
        <div
          className={cn(
            "pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-r-[var(--control-radius)] pr-1 pl-1.5 opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
            selected && !menuShown
              ? "bg-sidebar-row-selected shadow-[-8px_0_6px_-2px_var(--sidebar-row-selected)]"
              : "bg-sidebar-row-hover shadow-[-8px_0_6px_-2px_var(--sidebar-row-hover)]",
            menuShown && "pointer-events-auto opacity-100",
          )}
        >
          <Menu open={menuOpen} onOpenChange={setMenuOpen} onOpenChangeComplete={closed}>
            <MenuTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={`Tùy chọn ${name}`}
                  title="Tùy chọn"
                />
              }
            >
              <Ellipsis />
            </MenuTrigger>
            <MenuPopup align="start" finalFocus={false}>
              <RowActionItems actions={actions} />
            </MenuPopup>
          </Menu>
        </div>
      </ContextMenuTrigger>
      <ContextMenuPopup finalFocus={false}>
        <RowActionItems actions={actions} />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

const ROW_LINK = "flex min-h-8 min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5";

function EmptySeriesRow({ series }: { series: Series }) {
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { seriesId?: string };
  const create = () => {
    requestSeriesFocus(series.id);
    void navigate({ to: "/series/$seriesId", params: { seriesId: series.id } });
  };
  return (
    <>
      <SidebarRow
        name={series.name}
        selected={params.seriesId === series.id}
        link={<Link to="/series/$seriesId" params={{ seriesId: series.id }} className={ROW_LINK} />}
        actions={[
          { label: "Tạo video", icon: Plus, onClick: create },
          "separator",
          { label: "Xóa", icon: Trash2, destructive: true, onClick: () => setDeleting(true) },
        ]}
      />
      <DeleteSeriesDialog series={series} open={deleting} onOpenChange={setDeleting} />
    </>
  );
}

function SessionCard({ seriesName, titles }: { seriesName: string; titles: string[] }) {
  return (
    <TooltipPopup className="flex w-72 flex-col gap-1.5">
      <div className="font-medium [overflow-wrap:anywhere]">{seriesName}</div>
      {titles.length > 0 && (
        <p className="line-clamp-4 leading-relaxed whitespace-pre-line text-muted-foreground">
          {titles.join("\n")}
        </p>
      )}
    </TooltipPopup>
  );
}

type SessionChange = { pinned?: boolean; done?: boolean; archived?: boolean };

function sessionActions(
  session: Session,
  handlers: {
    openSeries: () => void;
    rename: () => void;
    archive: () => void;
    remove: () => void;
    update: (change: SessionChange) => void;
  },
): RowAction[] {
  const openSeries: RowAction = {
    label: "Mở series",
    icon: SquareArrowOutUpRight,
    onClick: handlers.openSeries,
  };
  const archive: RowAction = { label: "Lưu trữ", icon: Archive, onClick: handlers.archive };
  const remove: RowAction = {
    label: "Xóa",
    icon: Trash2,
    destructive: true,
    onClick: handlers.remove,
  };
  if (session.archivedAt) {
    return [
      openSeries,
      {
        label: "Khôi phục",
        icon: ArchiveRestore,
        onClick: () => handlers.update({ archived: false }),
      },
      "separator",
      remove,
    ];
  }
  if (session.doneAt) {
    return [
      openSeries,
      { label: "Mở lại", icon: Undo2, onClick: () => handlers.update({ done: false }) },
      archive,
      "separator",
      remove,
    ];
  }
  const pinned = Boolean(session.pinnedAt);
  return [
    openSeries,
    { label: "Đổi tên", icon: Pencil, onClick: handlers.rename },
    {
      label: pinned ? "Bỏ ghim" : "Ghim",
      icon: pinned ? PinOff : Pin,
      onClick: () => handlers.update({ pinned: !pinned }),
    },
    { label: "Xong", icon: Check, onClick: () => handlers.update({ done: true }) },
    archive,
    "separator",
    remove,
  ];
}

function SessionRow({ session, seriesName }: { session: Session; seriesName: string }) {
  const [renaming, setRenaming] = useState(false);
  const renameAfterMenu = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { sessionId?: string };
  const making = Boolean(useVideosBeingMade()[session.id]);
  const titles = useScriptTitles(session.id);
  const label = sessionLabel(session, titles);
  const daysLeft = daysUntilPacked(session, Date.now());
  const showsDays = daysLeft !== null && daysLeft > 0;
  const { error, run } = useAction();
  const actions = sessionActions(session, {
    update: (change) => void run(() => updateSession(session.id, change)),
    openSeries: () =>
      void navigate({ to: "/series/$seriesId", params: { seriesId: session.seriesId } }),
    rename: () => {
      renameAfterMenu.current = true;
    },
    archive: () => setArchiving(true),
    remove: () => setDeleting(true),
  });

  return (
    <>
      {renaming ? (
        <RenameInput session={session} run={run} onDone={() => setRenaming(false)} />
      ) : (
        <SidebarRow
          name={label}
          selected={params.sessionId === session.id}
          link={
            <Link
              to="/sessions/$sessionId"
              params={{ sessionId: session.id }}
              className={ROW_LINK}
              onDoubleClick={() => setRenaming(true)}
            />
          }
          marks={
            making || session.pinnedAt || showsDays ? (
              <>
                {making && <MakingVideos />}
                {session.pinnedAt && (
                  <Pin aria-label="Đã ghim" className="size-3.5 text-sidebar-muted-foreground" />
                )}
                {showsDays && (
                  <span className="text-xs text-sidebar-muted-foreground">còn {daysLeft} ngày</span>
                )}
              </>
            ) : null
          }
          tooltip={<SessionCard seriesName={seriesName} titles={[...new Set(titles)]} />}
          actions={actions}
          onMenuClosed={() => {
            if (renameAfterMenu.current) {
              renameAfterMenu.current = false;
              setRenaming(true);
            }
          }}
        />
      )}
      {error && <p className="px-2 py-1 text-xs text-destructive-foreground">{error}</p>}
      <DeleteSessionDialog session={session} open={deleting} onOpenChange={setDeleting} />
      <ArchiveSessionDialog session={session} open={archiving} onOpenChange={setArchiving} />
    </>
  );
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

function RenameInput({
  session,
  run,
  onDone,
}: {
  session: Session;
  run: ReturnType<typeof useAction>["run"];
  onDone: () => void;
}) {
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
    if (save && name && name !== session.name) {
      await run(async () => {
        await api.invoke("session:update", { id: session.id, name });
        await refreshWorkspace();
      });
    }
    onDone();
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
