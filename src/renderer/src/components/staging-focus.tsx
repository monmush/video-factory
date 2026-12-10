import type { BatchBudget } from "@shared/cost/budget-batch";
import { directionAt } from "@shared/direction";
import { unstarted } from "@shared/edit-in-place";
import { type Asset, mediaUrl, type Script } from "@shared/ipc";
import { cleanWords, draftOf, scriptLineOf } from "@shared/line-words";
import { ROUTE_LABEL, type Route } from "@shared/live-plan";
import { sceneBrief, sceneFraming, sceneMoves, sceneSeconds } from "@shared/scene";
import {
  MERGE_WISH,
  mergeAt,
  mergeSideOf,
  type SceneAction,
  sceneAction,
} from "@shared/scene-actions";
import { NO_PLACE } from "@shared/series-place";
import { isRead } from "@shared/speech";
import {
  type FrameUse,
  frameInventory,
  frameOfScene,
  pictureState,
  scenesText,
  TREATMENT_ROUTES,
  treatmentOf,
  treatmentRoute,
} from "@shared/staging-facts";
import { wordsChangeable } from "@shared/video-fix";
import { type JobFrame, type JobShot, jobPace, type VideoJob } from "@shared/video-job";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ImageIcon,
  MessageSquarePlus,
  Pencil,
  PenLine,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import { addRefs, requestChatFocus } from "@/lib/board";
import { lineSavedNotice, removeScriptLine, showBoardNotice } from "@/lib/board-notice";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useWordsOnVideo } from "@/lib/words-on-video";
import { useWorkspace } from "@/lib/workspace";
import { BoardToast } from "./board-notice";
import { ImageViewer } from "./image-viewer";
import { LineEditor } from "./line-editor";
import type { Batch } from "./make-all";
import { ReadyCheckDialog } from "./ready-check";
import {
  MERGING_TEXT,
  PlanningSteps,
  rewordedText,
  SceneEditor,
  SpokenLine,
  sceneActionLabel,
  useNamedNote,
} from "./shot-brief";
import { CardMenu, planningWork, useCard, Versions } from "./staging-card";
import { StagingPrice } from "./staging-price";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./ui/menu";
import { OpenedHeader } from "./video-parts";
import type { ListPlace } from "./video-table";

const WIDE_PX = 650;
const FILTER_FROM_SCENES = 12;

type Filter = Route | "reused";

function useWidth() {
  const [width, setWidth] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!element) return;
    observer.current = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.current.observe(element);
  }, []);
  return [ref, width] as const;
}

interface Selection {
  anchor: number;
  active: number;
  range: number[];
  texts: string[];
}

const single = (index: number, job: VideoJob | null): Selection => ({
  anchor: index,
  active: index,
  range: [index],
  texts: [job?.shots[index]?.text ?? ""],
});

const rowId = (scriptId: string, index: number) => `scene-${scriptId}-${index}`;

function useSceneTools(sessionId: string, script: Script, job: VideoJob, editableStatus: boolean) {
  const { assets } = useWorkspace();
  const { error, run } = useAction();
  const ids = { sessionId, scriptId: script.id };
  const open = unstarted(job);
  const keyframes = job.live?.plan.keyframes ?? [];
  const pendingWish = (shot: JobShot) => {
    const wanted = directionAt(job.direction, shot.text)?.want;
    if (!wanted || !job.stagedDirection) return undefined;
    return directionAt(job.stagedDirection, shot.text)?.want === wanted ? undefined : wanted;
  };
  const toMerge = (shot: JobShot) => mergeSideOf(pendingWish(shot));
  const editable = open && !script.changing && editableStatus;
  const changed = open ? job.reworded : undefined;
  return {
    job,
    open,
    editable,
    error,
    run,
    ids,
    speakerOf: (shot: JobShot) => {
      if (!shot.text.trim()) return "";
      const line = job.lines[shot.lineIndex];
      const character = assets.find((a) => a.id === (line?.characterId ?? shot.characterId));
      return character?.name ?? line?.speaker ?? shot.speaker ?? "";
    },
    framing: (shot: JobShot) => sceneFraming(shot, keyframes),
    read: (shot: JobShot) =>
      Boolean(job.segments?.some((s) => isRead(s) && s.shots.includes(shot.index))),
    seconds: (shot: JobShot) => sceneSeconds(shot, jobPace(job)),
    pendingWish,
    toMerge,
    briefOf: (shot: JobShot) => (toMerge(shot) ? undefined : pendingWish(shot)) ?? sceneBrief(shot),
    directed: (shot: JobShot) =>
      Boolean(directionAt(job.direction, shot.text)) && !mergeAt(job.direction, shot),
    reworded: (shot: JobShot) =>
      Array.isArray(changed?.scenes) && changed.scenes.includes(shot.index),
    actionOf: (shot: JobShot) =>
      editable && !toMerge(shot) ? sceneAction(job, script.lines, shot) : null,
    act: (shot: JobShot, action: SceneAction) =>
      run(() =>
        action.kind === "merge"
          ? api.invoke("video:direct", { ...ids, words: shot.text, want: MERGE_WISH[action.into] })
          : removeScriptLine(sessionId, script.id, { index: action.index, was: action.was }),
      ),
    unmerge: (shot: JobShot) =>
      run(() => api.invoke("video:direct", { ...ids, words: shot.text, want: "" })),
    saveBrief: (shot: JobShot, value: string) => {
      const want = value.replace(/\s+/g, " ").trim();
      const had = directionAt(job.direction, shot.text);
      if (want === (pendingWish(shot) ?? sceneBrief(shot) ?? "") || (!want && !had)) return;
      void run(() => api.invoke("video:direct", { ...ids, words: shot.text, want }));
    },
    setFresh: (frame: JobFrame, fresh: boolean) =>
      run(() => api.invoke("video:fresh-picture", { ...ids, frameId: frame.id, fresh })),
  };
}

type SceneTools = ReturnType<typeof useSceneTools>;

function pictureOf(job: VideoJob, frame: JobFrame): string | null {
  if (frame.file) return mediaUrl.video(job.sessionId, job.scriptId, frame.file);
  if (frame.materialFile && !frame.fresh)
    return mediaUrl.material(job.seriesId, frame.materialFile);
  return null;
}

export function StagingFocus({
  sessionId,
  script,
  number,
  batch,
  budget,
  placeReady,
  scene,
  onScene,
  place,
}: {
  sessionId: string;
  script: Script;
  number: number;
  batch: Batch;
  budget: BatchBudget | null;
  placeReady: boolean;
  scene: number | null;
  onScene: (scene: number) => void;
  place: ListPlace;
}) {
  const card = useCard(sessionId, script, batch, budget, placeReady);
  const { job, staging } = card;
  const started = staging.status === "started";
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [wishesOpen, setWishesOpen] = useState(false);
  const planned = job?.plan && !job.planning ? job : null;
  const inventory = planned ? frameInventory(planned) : [];
  const whole = (planned?.direction ?? []).filter((d) => !d.words);
  const summary = script.staging?.trim() ?? "";
  const stagedPlace = useAddedPlace(sessionId, planned);
  const [selection, setSelection] = useState<Selection>(() =>
    single(Math.max(0, Math.min((scene ?? 1) - 1, (planned?.shots.length ?? 1) - 1)), planned),
  );
  const { error: noteError, run } = useAction();
  const openVideo = useNavigate();
  const commit = async (ids: string[]) => {
    await api.invoke("session:approve", sessionId, ids);
    await openVideo({
      to: "/sessions/$sessionId/videos",
      params: { sessionId },
      search: { video: script.id },
    });
  };
  const toVideo = placeReady && !batch.committed.includes(script.id);
  const makeThis = () =>
    batch.make.needsCheck([script.id])
      ? batch.make.open([script.id])
      : run(() => commit([script.id]));
  const unstaged = staging.status === "none" && placeReady && !script.changing && !planned;
  const editableStatus =
    staging.status === "ready" ||
    (staging.status === "outdated" && staging.reasons.every((r) => r === "wishes"));

  return (
    <section
      aria-label={`Dàn dựng #${number}`}
      className="flex h-full min-h-0 flex-col"
      {...planningWork(script, staging, job)}
    >
      <OpenedHeader
        sessionId={sessionId}
        script={script}
        number={number}
        place={place}
        current="staging"
        previousLabel="Video trước"
        nextLabel="Video sau"
        marks={
          <Versions
            sessionId={sessionId}
            script={script}
            batch={batch}
            onPick={(member) => place.show(member.id)}
          />
        }
        menu={
          <CardMenu
            sessionId={sessionId}
            script={script}
            canRestage={placeReady && staging.status === "ready"}
            onRestage={() => card.stage(true)}
          />
        }
      >
        {card.ready ? (
          <>
            {card.price}
            {card.overBudget}
            {toVideo && (
              <Button size="sm" onClick={makeThis}>
                Tạo video
                <ArrowRight />
              </Button>
            )}
          </>
        ) : started && job ? (
          <StagingPrice job={job} line={null} budgetUsd={null} />
        ) : (
          !unstaged && (
            <>
              {card.status}
              {card.action}
            </>
          )
        )}
      </OpenedHeader>
      {planned && (summary || whole.length > 0 || stagedPlace) && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          {stagedPlace && <PlaceName place={stagedPlace} />}
          {summary && (
            <Button
              variant="ghost-muted"
              size="xs"
              aria-expanded={summaryOpen}
              className={cn(summaryOpen && "bg-accent text-foreground")}
              onClick={() => setSummaryOpen(!summaryOpen)}
            >
              Mô tả chung
            </Button>
          )}
          {whole.length > 0 && (
            <Button
              variant="ghost-muted"
              size="xs"
              aria-expanded={wishesOpen}
              className={cn(wishesOpen && "bg-accent text-foreground")}
              onClick={() => setWishesOpen(!wishesOpen)}
            >
              Yêu cầu cả video ({whole.length})
            </Button>
          )}
        </div>
      )}
      {planned && summaryOpen && summary && <Summary text={summary} />}
      {planned && wishesOpen && whole.length > 0 && (
        <Wishes
          wishes={whole}
          onRemove={
            unstarted(planned)
              ? (at) =>
                  run(() =>
                    api.invoke("video:direct", { sessionId, scriptId: script.id, want: "", at }),
                  )
              : undefined
          }
        />
      )}
      {planned?.reworded && unstarted(planned) && staging.status !== "outdated" && (
        <Notice text={rewordedText(planned.reworded)} />
      )}
      {(card.error || noteError) && <Notice text={card.error ?? noteError ?? ""} failed />}
      {job?.planning ? (
        <div className="px-6 py-5">
          <PlanningSteps steps={job.planningSteps?.length ? job.planningSteps : ["Đọc kịch bản"]} />
        </div>
      ) : planned ? (
        <Planned
          sessionId={sessionId}
          script={script}
          job={planned}
          inventory={inventory}
          editableStatus={editableStatus}
          outdated={staging.status === "outdated"}
          selection={selection}
          onSelection={(next) => {
            setSelection(next);
            onScene(next.active + 1);
          }}
          onBack={place.onBack}
        />
      ) : unstaged ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          {card.status}
          <Button onClick={() => card.stage()}>Dàn dựng</Button>
        </div>
      ) : (
        !placeReady && <Notice text={NO_PLACE} />
      )}
      <ReadyCheckDialog
        sessionId={sessionId}
        scope={batch.make.scope ?? []}
        open={batch.make.scope !== null}
        onOpenChange={(next) => {
          if (!next) batch.make.close();
        }}
        onCommit={commit}
      />
      <BoardToast sessionId={sessionId} />
    </section>
  );
}

function useAddedPlace(sessionId: string, job: VideoJob | null): Asset | null {
  const { sessions, series, assets } = useWorkspace();
  const seriesId = sessions.find((s) => s.id === sessionId)?.seriesId;
  if (!job?.useEnvironment || !series.find((s) => s.id === seriesId)?.inventPlaces) return null;
  return assets.find((a) => a.id === job.placeId) ?? null;
}

function PlaceName({ place }: { place: Asset }) {
  return (
    <span className="mr-2 flex min-w-0 items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">Bối cảnh</span>
      <span className="truncate">{place.name}</span>
      {place.images.length === 0 && <Badge variant="outline">Mới</Badge>}
    </span>
  );
}

function Summary({ text }: { text: string }) {
  const named = useNamedNote(text);
  return (
    <div className="border-b px-6 py-3">
      <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-line" data-selectable>
        {named}
      </p>
    </div>
  );
}

function Wishes({
  wishes,
  onRemove,
}: {
  wishes: { at: string; want: string }[];
  onRemove: ((at: string) => void) | undefined;
}) {
  return (
    <ul className="flex flex-col gap-1 border-b px-6 py-3 text-sm">
      {wishes.map((d) => (
        <li key={d.at} className="flex items-start gap-2">
          <PenLine className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1" data-selectable>
            {d.want}
          </span>
          {onRemove && (
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label="Bỏ"
              onClick={() => onRemove(d.at)}
            >
              <X />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Notice({ text, failed }: { text: string; failed?: boolean }) {
  if (!text) return null;
  return (
    <p
      className={cn(
        "border-b px-6 py-2 text-xs",
        failed ? "text-destructive-foreground" : "text-muted-foreground",
      )}
    >
      {text}
    </p>
  );
}

function Planned({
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
  const openedScript = script.id;
  useEffect(() => {
    if (openedScript) outlineRef.current?.focus({ preventScroll: true });
  }, [openedScript]);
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

function ChatAbout({
  sessionId,
  script,
  scenes,
}: {
  sessionId: string;
  script: Script;
  scenes: number[];
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        addRefs(sessionId, [script.id]);
        requestChatFocus(sessionId, `Cảnh ${scenesText(scenes)}: `);
      }}
    >
      <MessageSquarePlus />
      Nhắc trong chat
    </Button>
  );
}

function ManyScenes({
  sessionId,
  script,
  shots,
  tools,
}: {
  sessionId: string;
  script: Script;
  shots: JobShot[];
  tools: SceneTools;
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-4 px-6 py-5">
      <h3 className="font-medium">Cảnh {scenesText(shots.map((s) => s.index))}</h3>
      <ul className="flex flex-col gap-2 text-sm">
        {shots.map((shot) => (
          <li key={shot.index} className="grid grid-cols-[1.75rem_6rem_minmax(0,1fr)] gap-2">
            <span className="text-right text-xs leading-5 text-muted-foreground tabular-nums">
              {shot.index + 1}
            </span>
            <span>{treatmentOf(shot) ?? ""}</span>
            <span className="line-clamp-2" data-selectable>
              {tools.briefOf(shot) ?? tools.speakerOf(shot)}
            </span>
          </li>
        ))}
      </ul>
      <div>
        <ChatAbout sessionId={sessionId} script={script} scenes={shots.map((s) => s.index)} />
      </div>
    </div>
  );
}

function SceneInspector({
  sessionId,
  script,
  shot,
  tools,
  use,
  onView,
  onScene,
}: {
  sessionId: string;
  script: Script;
  shot: JobShot;
  tools: SceneTools;
  use: FrameUse | undefined;
  onView: (frame: JobFrame, from: HTMLElement) => void;
  onScene: (index: number) => void;
}) {
  const navigate = useNavigate();
  const { job } = tools;
  const [editing, setEditing] = useState(false);
  const words = useWords(sessionId, script, job, shot, tools.run);
  const brief = tools.briefOf(shot);
  const merging = tools.toMerge(shot);
  const action = tools.actionOf(shot);
  const speaker = tools.speakerOf(shot);
  const spoken = shot.text.trim().length > 0;
  const marks = [
    { label: "Chuyển động", on: sceneMoves(shot), yours: false },
    { label: "Tiếng động", on: Boolean(shot.sound), yours: false },
    { label: "Theo ý bạn", on: tools.directed(shot), yours: true },
    { label: "Vừa sửa", on: tools.reworded(shot), yours: true },
  ].filter((mark) => mark.on);
  const seen = brief ?? <span className="text-muted-foreground">Chưa có mô tả</span>;
  const picture = use ? pictureOf(job, use.frame) : null;

  const pictureBlock = use && (
    <Block label="Ảnh">
      {picture && <ScenePicture url={picture} onView={(from) => onView(use.frame, from)} />}
      <PictureFacts shot={shot} use={use} tools={tools} onView={onView} onScene={onScene} />
    </Block>
  );

  return (
    <div className="@container flex max-w-5xl flex-col gap-5 px-6 py-5">
      <h3 className="flex flex-wrap items-baseline gap-x-2.5 text-sm">
        <span className="font-medium">Cảnh {shot.index + 1}</span>
        <span>{tools.framing(shot)}</span>
        {treatmentOf(shot) && <span>{treatmentOf(shot)}</span>}
        <span className="text-muted-foreground tabular-nums">{tools.seconds(shot)} giây</span>
      </h3>
      <div
        className={cn(
          "grid items-start gap-5",
          picture &&
            "@md:grid-cols-2 @md:grid-rows-[auto_1fr] @md:gap-x-6 @2xl:grid-cols-[19rem_minmax(0,1fr)] @2xl:grid-rows-[auto_auto_1fr]",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 max-w-2xl flex-col gap-5",
            picture && "@md:col-start-2 @md:row-start-1",
          )}
        >
          {spoken && (
            <Block label={tools.read(shot) ? "Lời dẫn" : "Lời thoại"}>
              <p className="text-sm leading-relaxed" data-selectable>
                {speaker && <span className="mr-1.5 text-muted-foreground">{speaker}</span>}
                <SpokenLine text={shot.text} />
              </p>
            </Block>
          )}
          {words.editor}
          <Block label="Mô tả cảnh">
            {merging ? (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                {MERGING_TEXT[merging]}
                {tools.open && (
                  <Button variant="ghost-muted" size="xs" onClick={() => tools.unmerge(shot)}>
                    Hoàn tác
                  </Button>
                )}
              </p>
            ) : editing ? (
              <SceneEditor
                label={`Cảnh ${shot.index + 1}`}
                initial={brief ?? ""}
                onSave={(value) => {
                  setEditing(false);
                  tools.saveBrief(shot, value);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : tools.open ? (
              <button
                type="button"
                className="group/seen -mx-1.5 -my-0.5 cursor-text rounded-md px-1.5 py-0.5 text-left text-sm leading-relaxed outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setEditing(true)}
              >
                {seen}
                <Pencil
                  className="-mr-4.5 ml-1.5 inline size-3 align-baseline text-muted-foreground opacity-0 transition-opacity group-hover/seen:opacity-100 group-focus-visible/seen:opacity-100"
                  aria-hidden
                />
              </button>
            ) : (
              <p className="text-sm leading-relaxed" data-selectable>
                {seen}
              </p>
            )}
          </Block>
          {!picture && pictureBlock}
          {marks.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {marks.map((mark) => (
                <Badge key={mark.label} variant={mark.yours ? "secondary" : "outline"}>
                  {mark.label}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div
          className={cn(
            "flex flex-col gap-2",
            picture &&
              "@md:col-span-2 @md:row-start-3 @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-2",
          )}
        >
          <div className="-ml-1 flex flex-wrap items-center gap-1.5">
            <ChatAbout sessionId={sessionId} script={script} scenes={[shot.index]} />
            {action && (
              <Button variant="ghost-muted" size="sm" onClick={() => tools.act(shot, action)}>
                {sceneActionLabel(action)}
              </Button>
            )}
            {words.open && (
              <Button variant="ghost-muted" size="sm" onClick={words.open}>
                <PenLine />
                Sửa lời thoại
              </Button>
            )}
            <Button
              variant="ghost-muted"
              size="sm"
              onClick={() =>
                void navigate({
                  to: "/sessions/$sessionId/scripts",
                  params: { sessionId },
                  search: { script: script.id },
                })
              }
            >
              <Pencil />
              Sửa kịch bản
            </Button>
          </div>
          {tools.error && <p className="text-xs text-destructive-foreground">{tools.error}</p>}
        </div>
        {picture && (
          <div className="w-full max-w-64 @md:col-start-1 @md:row-span-2 @md:row-start-1 @md:max-w-none @2xl:row-span-3">
            {pictureBlock}
          </div>
        )}
      </div>
    </div>
  );
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-xs leading-tight text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function useWords(
  sessionId: string,
  script: Script,
  job: VideoJob,
  shot: JobShot,
  run: SceneTools["run"],
): { open: (() => void) | null; editor: ReactNode } {
  const onVideo = useWordsOnVideo(sessionId);
  const [editing, setEditing] = useState(false);
  const typed = useRef("");
  const ids = { sessionId, scriptId: script.id };
  if (!wordsChangeable(job)) return { open: null, editor: null };
  const lineWords = () =>
    draftOf(job, shot.lineIndex)?.text ?? job.lines[shot.lineIndex]?.text ?? "";
  const toVideo = () => {
    setEditing(false);
    const text = cleanWords(typed.current);
    const current = cleanWords(job.lines[shot.lineIndex]?.text ?? "");
    if (text && text !== current) {
      void run(() => onVideo.draftAndOpen(script.id, shot.lineIndex, text));
    } else if (draftOf(job, shot.lineIndex)) {
      void run(() => api.invoke("video:draft-words", { ...ids, line: shot.lineIndex, text: "" }));
    }
  };
  const asNewVersion = () => {
    setEditing(false);
    const index = scriptLineOf(script.lines, shot.lineIndex);
    const was = index === null ? undefined : script.lines[index]?.text;
    const text = cleanWords(typed.current);
    if (index === null || was === undefined || !text || text === cleanWords(was)) return;
    void run(async () => {
      const saved = await api.invoke("board:edit-line", { ...ids, index, was, text });
      if (saved) showBoardNotice(sessionId, lineSavedNotice(saved, "Đã sửa lời thoại"));
    });
  };
  return {
    open: editing
      ? null
      : () => {
          typed.current = lineWords();
          setEditing(true);
        },
    editor: editing && (
      <LineEditor
        label={`Lời thoại câu ${shot.lineIndex + 1}`}
        initial={lineWords()}
        onChange={(text) => {
          typed.current = text;
        }}
        onSave={asNewVersion}
        onCancel={() => setEditing(false)}
        onVideo={toVideo}
      />
    ),
  };
}

function ScenePicture({ url, onView }: { url: string; onView: (from: HTMLElement) => void }) {
  return (
    <button
      type="button"
      aria-label="Xem ảnh"
      className="w-full cursor-zoom-in overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={(e) => onView(e.currentTarget)}
    >
      <img src={url} alt="" draggable={false} className="block h-auto w-full" />
    </button>
  );
}

function PictureFacts({
  shot,
  use,
  tools,
  onView,
  onScene,
}: {
  shot: JobShot;
  use: FrameUse;
  tools: SceneTools;
  onView: (frame: JobFrame, from: HTMLElement) => void;
  onScene: (index: number) => void;
}) {
  const others = use.scenes.filter((i) => i !== shot.index);
  return (
    <div className="flex flex-col items-start gap-2 text-xs text-muted-foreground">
      <ReuseChoice frame={use.frame} moving={Boolean(shot.materialClip)} tools={tools} />
      {others.length > 0 && (
        <span className="flex flex-wrap items-center gap-1">
          Dùng chung với cảnh
          {others.map((i) => (
            <Button
              key={i}
              variant="outline"
              size="xs"
              className="min-w-6 px-1.5 tabular-nums"
              onClick={() => onScene(i)}
            >
              {i + 1}
            </Button>
          ))}
        </span>
      )}
      {use.references.length > 0 && (
        <References job={tools.job} frames={use.references} onView={onView} />
      )}
    </div>
  );
}

function ReuseChoice({
  frame,
  moving,
  tools,
}: {
  frame: JobFrame;
  moving: boolean;
  tools: SceneTools;
}) {
  const state = pictureState(frame);
  const material = state !== "made" && Boolean(frame.materialFile);
  const reused = state === "reused";
  const label =
    state === "made"
      ? "Đã có ảnh"
      : reused
        ? moving
          ? "Dùng lại cảnh động"
          : "Dùng lại"
        : "Ảnh mới";
  return (
    <span className="flex items-center gap-2 text-sm text-foreground">
      {label}
      {material && tools.open && tools.editable && (
        <Button variant="outline" size="xs" onClick={() => tools.setFresh(frame, reused)}>
          {reused ? "Tạo mới" : "Dùng lại"}
        </Button>
      )}
    </span>
  );
}

const FRAME_KIND: Record<JobFrame["kind"], string> = {
  wide: "Toàn cảnh",
  character: "Nhân vật",
  detail: "Cận chi tiết",
  product: "Sản phẩm",
};

function References({
  job,
  frames,
  onView,
}: {
  job: VideoJob;
  frames: JobFrame[];
  onView: (frame: JobFrame, from: HTMLElement) => void;
}) {
  const { assets } = useWorkspace();
  const describe = (frame: JobFrame) =>
    [FRAME_KIND[frame.kind], assets.find((a) => a.id === frame.characterId)?.name]
      .filter(Boolean)
      .join(", ");
  return (
    <div className="flex flex-col gap-1.5">
      Ảnh tham chiếu
      <ul className="flex flex-wrap gap-3">
        {frames.map((frame) => (
          <li key={frame.id} className="flex w-32 flex-col gap-1.5">
            <Thumb url={pictureOf(job, frame)} onView={(from) => onView(frame, from)} />
            {describe(frame)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thumb({ url, onView }: { url: string | null; onView: (from: HTMLElement) => void }) {
  if (!url) {
    return (
      <span className="flex aspect-[9/16] w-full items-center justify-center rounded-lg border bg-muted">
        <ImageIcon className="size-5" aria-hidden />
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label="Xem ảnh"
      className="aspect-[9/16] w-full cursor-zoom-in overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={(e) => onView(e.currentTarget)}
    >
      <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
    </button>
  );
}
