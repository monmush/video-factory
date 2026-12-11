import { formatSeconds } from "@shared/board";
import type { Script } from "@shared/ipc";
import { scriptSeconds } from "@shared/pace";
import type { Stack } from "@shared/versions";
import { Pin } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useLiveWriting } from "@/lib/chat";
import { useStaging } from "@/lib/staging";
import { cn } from "@/lib/utils";
import { agentWork } from "@/lib/wow-mode";
import {
  NUMBER_CELL,
  VersionControl,
  type VideoColumn,
  VideoRow,
  VideoTable,
  WIDE_CELL,
} from "../video-table";
import { CardBadge, ChangeMark, OverBudgetPrice, RefMark, ShortenBadge, WorkBadge } from "./badges";
import { ContextCardMenu, ScriptMenu } from "./menus";
import type { SharedProps } from "./types";

function moveFocus(e: KeyboardEvent<HTMLElement>, container: Element): boolean {
  const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!step) return false;
  const cards = [...container.querySelectorAll<HTMLElement>("[data-video-open]")];
  const current = cards.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return false;
  e.preventDefault();
  cards[current + step]?.focus();
  return true;
}

export function moveFocusInTable(e: KeyboardEvent<HTMLElement>): boolean {
  const table = e.currentTarget.closest("[data-script-table]");
  if (!table) return false;
  return moveFocus(e, table);
}

export const lengthOf = (script: Script, seriesTargetSec: number) =>
  script.status === "ready" ? formatSeconds(scriptSeconds(script, seriesTargetSec)) : null;

const ROW_GRID =
  "grid-cols-[2.75rem_minmax(8rem,1fr)_10rem_2.5rem] @3xl:grid-cols-[2.75rem_minmax(8rem,1fr)_7rem_10rem_2.5rem] @5xl:grid-cols-[2.75rem_minmax(10rem,3fr)_minmax(0,2fr)_7rem_10rem_2.5rem]";

const LINE_CELL = "hidden @5xl:block";

const COLUMNS: VideoColumn[] = [
  { key: "line", label: "Lời thoại", className: LINE_CELL },
  { key: "length", label: "Độ dài", className: cn(WIDE_CELL, NUMBER_CELL) },
  { key: "state" },
];

export function ScriptRows({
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
        {...agentWork(`script:${script.id}`, writing && "Đang viết lời thoại", "writer")}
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
