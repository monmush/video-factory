import type { Script } from "@shared/ipc";
import { ROUTE_LABEL, type Route } from "@shared/live-plan";
import {
  type FrameUse,
  frameOfScene,
  pictureState,
  TREATMENT_ROUTES,
  treatmentOf,
  treatmentRoute,
} from "@shared/staging-facts";
import type { JobFrame, JobShot, VideoJob } from "@shared/video-job";
import { ArrowLeft } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ImageViewer } from "../image-viewer";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { ManyScenes, SceneInspector } from "./inspector";
import type { Filter, SceneTools, Selection } from "./shared";
import {
  FILTER_FROM_SCENES,
  pictureOf,
  rowId,
  single,
  useSceneTools,
  useWidth,
  WIDE_PX,
} from "./shared";

export function Planned({
  sessionId,
  script,
  job,
  inventory,
  editableStatus,
  outdated,
  selection,
  onSelection,
  onBack,
}: {
  sessionId: string;
  script: Script;
  job: VideoJob;
  inventory: FrameUse[];
  editableStatus: boolean;
  outdated: boolean;
  selection: Selection;
  onSelection: (selection: Selection) => void;
  onBack: () => void;
}) {
  const tools = useSceneTools(sessionId, script, job, editableStatus);
  const [areaRef, width] = useWidth();
  const wide = width === null || width >= WIDE_PX;
  const [inspecting, setInspecting] = useState(false);
  const [filter, setFilter] = useState<Filter | null>(null);
  const outlineRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const outlineScroll = useRef(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const viewedFrom = useRef<HTMLElement | null>(null);
  const shots = job.shots;
  const reused = (shot: JobShot) => {
    const use = frameOfScene(inventory, shot.index);
    return use ? pictureState(use.frame) === "reused" : false;
  };
  const shown = (shot: JobShot, by: Filter | null) =>
    by === null || (by === "reused" ? reused(shot) : treatmentRoute(shot) === by);
  const visible = shots.filter((s) => shown(s, filter)).map((s) => s.index);
  const matches =
    selection.range.length > 1 &&
    selection.range.every((i, k) => shots[i]?.text === selection.texts[k]);
  const fallback = Math.min(selection.active, shots.length - 1);
  const active = visible.includes(fallback) ? fallback : (visible[0] ?? fallback);
  const selected = matches ? selection.range.filter((i) => visible.includes(i)) : [active];

  const select = (index: number, extend = false) => {
    const anchor = extend ? selection.anchor : index;
    const from = visible.indexOf(anchor);
    const to = visible.indexOf(index);
    const range =
      from < 0 || to < 0 ? [index] : visible.slice(Math.min(from, to), Math.max(from, to) + 1);
    onSelection({ anchor, active: index, range, texts: range.map((i) => shots[i]?.text ?? "") });
  };

  useEffect(() => {
    document.getElementById(rowId(script.id, active))?.scrollIntoView({ block: "nearest" });
  }, [active, script.id]);

  const focusOutline = () => requestAnimationFrame(() => outlineRef.current?.focus());
  useEffect(() => {
    if (script.id) outlineRef.current?.focus({ preventScroll: true });
  }, [script.id]);
  const focusInspector = () => requestAnimationFrame(() => inspectorRef.current?.focus());
  const openInspector = () => {
    if (!wide) {
      outlineScroll.current = outlineRef.current?.scrollTop ?? 0;
      setInspecting(true);
    }
    focusInspector();
  };
  const closeInspector = () => {
    setInspecting(false);
    requestAnimationFrame(() => {
      if (outlineRef.current) outlineRef.current.scrollTop = outlineScroll.current;
      outlineRef.current?.focus();
    });
  };

  const onOutlineKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = visible.indexOf(active);
    const step = (to: number | undefined) => {
      e.preventDefault();
      if (to !== undefined) select(to, e.shiftKey);
    };
    if (e.key === "ArrowDown") step(visible[Math.min(at + 1, visible.length - 1)]);
    else if (e.key === "ArrowUp") step(visible[Math.max(at - 1, 0)]);
    else if (e.key === "Home") step(visible[0]);
    else if (e.key === "End") step(visible.at(-1));
    else if (e.key === "Enter") {
      e.preventDefault();
      openInspector();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onBack();
    }
  };

  const onInspectorKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (!e.currentTarget.contains(e.target as Node)) return;
    e.preventDefault();
    if (wide) focusOutline();
    else closeInspector();
  };

  const frames = [
    ...new Map(inventory.flatMap((u) => [u.frame, ...u.references]).map((f) => [f.id, f])).values(),
  ];
  const pictures = frames.flatMap((frame) => {
    const url = pictureOf(job, frame);
    return url ? [{ id: frame.id, url }] : [];
  });
  const viewFrame = (frame: JobFrame, from: HTMLElement) => {
    viewedFrom.current = from;
    setViewing(pictures.findIndex((p) => p.id === frame.id));
  };
  const showScene = (index: number) => {
    setFilter(null);
    onSelection(single(index, job));
    focusOutline();
  };

  const counts = new Map<Route, number>();
  for (const shot of shots) {
    const route = treatmentRoute(shot);
    if (route) counts.set(route, (counts.get(route) ?? 0) + 1);
  }
  const reusedCount = shots.filter(reused).length;

  return (
    <div ref={areaRef} className="flex min-h-0 flex-1">
      <div
        className={cn(
          "flex min-h-0 flex-col",
          wide ? "w-[360px] shrink-0 border-r" : "flex-1",
          !wide && inspecting && "hidden",
        )}
      >
        {shots.length > FILTER_FROM_SCENES && counts.size > 1 && (
          <SceneFilter
            filter={filter}
            counts={counts}
            reused={reusedCount}
            shown={visible.length}
            total={shots.length}
            onFilter={(next) => {
              setFilter(next);
              const first = shots.find((s) => shown(s, next));
              if (first) onSelection(single(first.index, job));
            }}
          />
        )}
        <div
          ref={outlineRef}
          role="listbox"
          tabIndex={0}
          aria-label="Các cảnh"
          aria-multiselectable
          aria-activedescendant={rowId(script.id, active)}
          onKeyDown={onOutlineKey}
          className={cn(
            "group/outline min-h-0 flex-1 overflow-y-auto py-1 outline-none",
            outdated && "opacity-60",
          )}
        >
          {visible.map((index) => {
            const shot = shots[index] as JobShot;
            return (
              <OutlineRow
                key={index}
                id={rowId(script.id, index)}
                shot={shot}
                tools={tools}
                reused={reusesPicture(frameOfScene(inventory, index))}
                selected={selected.includes(index)}
                active={index === active}
                onPick={(extend) => {
                  select(index, extend);
                  if (!extend && !wide) openInspector();
                }}
              />
            );
          })}
        </div>
      </div>
      {(wide || inspecting) && (
        <section
          ref={inspectorRef}
          tabIndex={-1}
          aria-label="Chi tiết cảnh"
          onKeyDown={onInspectorKey}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto outline-none"
        >
          {!wide && (
            <Button variant="ghost-muted" size="xs" className="mt-3 ml-4" onClick={closeInspector}>
              <ArrowLeft />
              Các cảnh
            </Button>
          )}
          {selected.length > 1 ? (
            <ManyScenes
              sessionId={sessionId}
              script={script}
              shots={selected.map((i) => shots[i] as JobShot)}
              tools={tools}
            />
          ) : shots[active] ? (
            <SceneInspector
              key={active}
              sessionId={sessionId}
              script={script}
              shot={shots[active] as JobShot}
              tools={tools}
              use={frameOfScene(inventory, active)}
              onView={viewFrame}
              onScene={showScene}
            />
          ) : null}
        </section>
      )}
      <ImageViewer
        images={pictures.map((p) => ({ url: p.url, origin: () => viewedFrom.current }))}
        index={viewing !== null && viewing >= 0 ? viewing : null}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
    </div>
  );
}

const REUSED_FILTER = "Dùng lại ảnh";

function SceneFilter({
  filter,
  counts,
  reused,
  shown,
  total,
  onFilter,
}: {
  filter: Filter | null;
  counts: ReadonlyMap<Route, number>;
  reused: number;
  shown: number;
  total: number;
  onFilter: (filter: Filter | null) => void;
}) {
  const routes = TREATMENT_ROUTES.filter((r) => counts.has(r));
  return (
    <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs">
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="xs" className="-ml-1.5" />}>
          {filter === null ? "Tất cả" : filter === "reused" ? REUSED_FILTER : ROUTE_LABEL[filter]}
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuRadioGroup
            value={filter ?? "all"}
            onValueChange={(value) => onFilter(value === "all" ? null : (value as Filter))}
          >
            <MenuRadioItem value="all" closeOnClick>
              Tất cả
            </MenuRadioItem>
            {routes.map((r) => (
              <MenuRadioItem key={r} value={r} closeOnClick>
                {ROUTE_LABEL[r]} ({counts.get(r)})
              </MenuRadioItem>
            ))}
            {reused > 0 && (
              <MenuRadioItem value="reused" closeOnClick>
                {REUSED_FILTER} ({reused})
              </MenuRadioItem>
            )}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
      <span className="ml-auto text-muted-foreground tabular-nums">
        {shown} / {total} cảnh
      </span>
    </div>
  );
}

const reusesPicture = (use: FrameUse | undefined) =>
  use !== undefined && pictureState(use.frame) === "reused";

function OutlineRow({
  id,
  shot,
  tools,
  reused,
  selected,
  active,
  onPick,
}: {
  id: string;
  shot: JobShot;
  tools: SceneTools;
  reused: boolean;
  selected: boolean;
  active: boolean;
  onPick: (extend: boolean) => void;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the list box handles the keys for its rows
    <div
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
      onClick={(e) => {
        if (!window.getSelection()?.toString()) onPick(e.shiftKey);
      }}
      className={cn(
        "mx-1 grid h-10 cursor-pointer grid-cols-[1.75rem_minmax(0,1fr)_5.75rem_3.25rem_1.75rem] items-center gap-2 rounded-md px-2 text-sm transition-colors",
        selected ? "bg-accent" : "hover:bg-accent/50",
        active &&
          "group-focus-visible/outline:ring-2 group-focus-visible/outline:ring-ring group-focus-visible/outline:ring-inset",
        tools.toMerge(shot) && "opacity-60",
      )}
    >
      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {shot.index + 1}
      </span>
      <span className="truncate">{tools.speakerOf(shot)}</span>
      <span className="truncate">{treatmentOf(shot) ?? ""}</span>
      <span className="truncate text-xs text-muted-foreground">{reused ? "Dùng lại" : ""}</span>
      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {tools.seconds(shot)}s
      </span>
    </div>
  );
}
