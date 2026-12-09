import type { Script } from "@shared/ipc";
import { stackOf } from "@shared/versions";
import { ArrowLeft, Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { pickVersion, useStacks } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";

export const WIDE_CELL = "hidden @3xl:block";
export const NUMBER_CELL = "text-right tabular-nums";
export const STATE_SPAN = "col-start-3 col-end-[-2]";

export function RowState({
  className,
  action,
  children,
}: {
  className?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <span className="block min-w-0 flex-1 truncate">{children}</span>
      {action && <span className="flex shrink-0 items-center">{action}</span>}
    </span>
  );
}

export interface VideoColumn {
  key: string;
  label?: string;
  className?: string;
}

export function VideoTable({
  label,
  grid,
  columns,
  children,
}: {
  label: string;
  grid: string;
  columns: readonly VideoColumn[];
  children: ReactNode;
}) {
  return (
    <div className="@container mx-auto w-full max-w-6xl">
      <section aria-label={label} className={cn("grid gap-x-4", grid)}>
        <div className="col-span-full grid grid-cols-subgrid border-b px-3 pb-1.5 text-xs text-muted-foreground">
          <span />
          <span />
          {columns.map((column) => (
            <span key={column.key} className={column.className}>
              {column.label}
            </span>
          ))}
          <span />
        </div>
        {children}
      </section>
    </div>
  );
}

export function VideoRow({
  script,
  number,
  onOpen,
  quiet,
  marks,
  below,
  children,
  className,
  ...row
}: Omit<ComponentProps<"div">, "title"> & {
  script: Script;
  number: number;
  onOpen?: (e: MouseEvent) => void;
  quiet?: boolean;
  marks?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <div
      {...row}
      className={cn(
        "col-span-full grid grid-cols-subgrid grid-rows-[1.75rem] items-center border-b px-3 py-2 text-sm last:border-b-0",
        className,
      )}
    >
      <span className="text-xs text-muted-foreground tabular-nums">#{number}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          data-video-open={script.id}
          disabled={!onOpen}
          onClick={onOpen}
          className={cn(
            "-mx-1 block min-w-0 cursor-pointer truncate rounded-md px-1 py-1 text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:no-underline",
            quiet && "text-muted-foreground",
          )}
        >
          {script.title || "…"}
        </button>
        {marks}
      </span>
      {children}
      {below && (
        <span className="col-start-2 col-end-[-1] flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-xs">
          {below}
        </span>
      )}
    </div>
  );
}

export interface ListPlace {
  onBack: () => void;
  show: (scriptId: string) => void;
  previous?: () => void;
  next?: () => void;
}

export function ListNav({
  place,
  previousLabel,
  nextLabel,
}: {
  place: ListPlace;
  previousLabel: string;
  nextLabel: string;
}) {
  return (
    <span className="flex shrink-0 items-center">
      <Button variant="ghost-muted" size="icon-sm" aria-label="Về danh sách" onClick={place.onBack}>
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label={previousLabel}
        title={previousLabel}
        disabled={!place.previous}
        onClick={place.previous}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label={nextLabel}
        title={nextLabel}
        disabled={!place.next}
        onClick={place.next}
      >
        <ChevronDown />
      </Button>
    </span>
  );
}

export function placeIn(
  rows: readonly { id: string }[],
  id: string,
  show: (scriptId: string) => void,
  onBack: () => void,
): ListPlace {
  const index = rows.findIndex((row) => row.id === id);
  const before = index > 0 ? rows[index - 1] : undefined;
  const after = index >= 0 ? rows[index + 1] : undefined;
  return {
    onBack,
    show,
    ...(before ? { previous: () => show(before.id) } : {}),
    ...(after ? { next: () => show(after.id) } : {}),
  };
}

export function VersionControl({
  sessionId,
  script,
  keyOf,
  onPick,
}: {
  sessionId: string;
  script: Script;
  keyOf: (script: Script) => ReactNode;
  onPick?: (script: Script) => void;
}) {
  const { stacks } = useStacks(sessionId);
  const stack = stackOf(stacks, script.id);
  if (!stack || stack.members.length < 2) return null;
  const count = stack.members.length;
  const at = stack.members.findIndex((member) => member.id === script.id) + 1;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost-muted"
            size="xs"
            className="shrink-0 font-normal tabular-nums"
            aria-label={`Bản ${at} trên ${count}`}
            title={`Bản ${at} trên ${count}`}
          />
        }
      >
        {at}/{count}
      </MenuTrigger>
      <MenuPopup align="start">
        {stack.members.map((member, i) => (
          <MenuItem
            key={member.id}
            onClick={() => {
              pickVersion(sessionId, stack.root, member.id);
              onPick?.(member);
            }}
          >
            <Check className={cn(member.id !== script.id && "invisible")} />
            <span className="flex-1">Bản {i + 1}</span>
            <span className="pl-4 text-xs text-muted-foreground tabular-nums">
              {member.status === "writing" ? "Đang viết" : keyOf(member)}
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

export function returnToRow(scriptId: string | null) {
  if (!scriptId) return;
  const target = document.querySelector<HTMLElement>(`[data-video-open="${CSS.escape(scriptId)}"]`);
  target?.scrollIntoView({ block: "nearest" });
  target?.focus({ preventScroll: true });
}
