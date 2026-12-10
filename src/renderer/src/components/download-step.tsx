import { type PickAnchor, pickRange } from "@shared/download";
import { mediaUrl } from "@shared/ipc";
import { jobTempo } from "@shared/tempo";
import {
  allPicked,
  type ExportVideo,
  exportableVideos,
  formatClock,
  pickAllChange,
  pickedVideos,
} from "@shared/video-export";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, FolderOpen, Maximize2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useBoard } from "@/lib/board";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { askVideoReveal } from "@/lib/video-reveal";
import { useSessionBookends } from "@/lib/workspace";
import { DownloadFullscreen } from "./download-fullscreen";
import { DownloadPlayer, KeyHints, PickButton, type Playhead, TileTick } from "./download-player";
import { SharedTempoMenu, TempoMenu } from "./tempo-menu";
import { Button } from "./ui/button";

interface OfferedVideo extends ExportVideo {
  src: string;
  tempo: number;
  pickedTempo: unknown;
  version: number | undefined;
}

function useOffered(sessionId: string): OfferedVideo[] | null {
  const board = useBoard(sessionId);
  const state = useVideoJobs(sessionId);
  const bookends = useSessionBookends(sessionId);
  if (!board || !state) return null;
  return exportableVideos(board.scripts, state.jobs, bookends).flatMap((video) => {
    const job = state.jobs.get(video.scriptId);
    if (!job?.final) return [];
    return [
      {
        ...video,
        src: mediaUrl.video(sessionId, video.scriptId, job.final),
        tempo: jobTempo(job),
        pickedTempo: job.tempo,
        version: board.scripts.find((s) => s.id === video.scriptId)?.version,
      },
    ];
  });
}

export function useHasDownloads(sessionId: string) {
  return (useOffered(sessionId)?.length ?? 0) > 0;
}

const arrivalVideo = (videos: readonly OfferedVideo[]) =>
  videos.find((v) => v.savedAt === null) ?? videos[0];

const TEXT_ENTRY =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]), textarea, select';
const CONTROL = 'button, a[href], input, select, [role="button"], [role="checkbox"], [role="link"]';
const OTHER_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"]';
const OWN_PLAYER = "[data-download-player]";

const elementOf = (target: EventTarget | null) => (target instanceof Element ? target : null);

const isTextEntry = (target: Element | null) =>
  Boolean(target?.closest(TEXT_ENTRY)) ||
  (target instanceof HTMLElement && target.isContentEditable);

const otherLayerOpen = () =>
  [...document.querySelectorAll(OTHER_LAYER)].some((layer) => !layer.closest(OWN_PLAYER));

function leftToKeyboard(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing) return true;
  return isTextEntry(elementOf(e.target)) || otherLayerOpen();
}

const isOtherControl = (target: Element | null) => {
  const control = target?.closest(CONTROL);
  return Boolean(control && !control.closest("[data-download-tile]"));
};

const tileButton = (grid: HTMLElement | null, scriptId: string) =>
  grid?.querySelector<HTMLElement>(`[data-script="${CSS.escape(scriptId)}"] button`) ?? null;

const focusIsOnTile = () => Boolean(document.activeElement?.closest("[data-download-tile]"));

export function DownloadStep({ sessionId }: { sessionId: string }) {
  const videos = useOffered(sessionId);
  if (!videos || videos.length === 0) return null;
  return <DownloadView sessionId={sessionId} videos={videos} />;
}

function DownloadView({ sessionId, videos }: { sessionId: string; videos: OfferedVideo[] }) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const action = useAction();
  const openVideos = useNavigate();
  const playhead = useRef<Playhead | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  const focusTileOnMove = useRef(false);
  const focusMovedByTab = useRef(false);
  const fullscreenFromTile = useRef(false);
  const anchor = useRef<PickAnchor | null>(null);
  const asked = useRef(new Map<string, boolean>());

  const current =
    videos.find((v) => v.scriptId === chosenId) ??
    ((chosenId === null ? arrivalVideo(videos) : videos[0]) as OfferedVideo);
  if (current.scriptId !== chosenId) setChosenId(current.scriptId);
  const index = videos.indexOf(current);

  const moveTo = (video: OfferedVideo) => {
    if (video.scriptId === current.scriptId) return;
    playhead.current = { src: video.src, time: 0, playing: true };
    setChosenId(video.scriptId);
  };

  const step = (by: 1 | -1) => {
    const next = videos[Math.min(Math.max(index + by, 0), videos.length - 1)];
    if (!next || next === current) return;
    focusTileOnMove.current = focusIsOnTile();
    moveTo(next);
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
  };

  const pick = (video: OfferedVideo, picked: boolean) => {
    const { scriptId } = video;
    asked.current.set(scriptId, picked);
    action.run(async () => {
      try {
        await api.invoke("video:pick", { sessionId, scriptIds: [scriptId], picked });
      } finally {
        if (asked.current.get(scriptId) === picked) asked.current.delete(scriptId);
      }
    });
  };

  const pickedOrAsked = (video: OfferedVideo) => asked.current.get(video.scriptId) ?? video.picked;

  const togglePick = () => pick(current, !pickedOrAsked(current));

  const togglePickAndMoveOn = () => {
    togglePick();
    step(1);
  };

  const clickTick = (video: OfferedVideo) => {
    const picked = !pickedOrAsked(video);
    anchor.current = { scriptId: video.scriptId, picked };
    pick(video, picked);
  };

  const pickRangeTo = (video: OfferedVideo) => {
    const order = videos.map((v) => v.scriptId);
    const change = pickRange(order, video.scriptId, anchor.current, current.scriptId);
    anchor.current = { scriptId: video.scriptId, picked: change.picked };
    action.run(() => api.invoke("video:pick", { sessionId, ...change }));
  };

  const toggleFullscreen = () => {
    if (!fullscreen) fullscreenFromTile.current = focusIsOnTile();
    setFullscreen(!fullscreen);
  };

  useEffect(() => {
    const onPointer = () => {
      focusMovedByTab.current = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") focusMovedByTab.current = true;
      if (leftToKeyboard(e)) return;
      const target = elementOf(e.target);
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        step(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === " " || e.key === "Enter") {
        if (focusMovedByTab.current && isOtherControl(target)) return;
        if (!e.repeat) (e.key === " " ? togglePlay : togglePickAndMoveOn)();
      } else if (e.code === "KeyF") {
        if (!e.repeat) toggleFullscreen();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const beforeThePlayerSeeks = true;
    window.addEventListener("keydown", onKey, beforeThePlayerSeeks);
    window.addEventListener("pointerdown", onPointer, beforeThePlayerSeeks);
    return () => {
      window.removeEventListener("keydown", onKey, beforeThePlayerSeeks);
      window.removeEventListener("pointerdown", onPointer, beforeThePlayerSeeks);
    };
  });

  const currentId = current.scriptId;
  useEffect(() => {
    const tile = tileButton(grid.current, currentId);
    tile?.closest("li")?.scrollIntoView({ block: "nearest" });
    if (!focusTileOnMove.current) return;
    focusTileOnMove.current = false;
    tile?.focus();
  }, [currentId]);

  const player = (className: string) => (
    <DownloadPlayer
      key={current.src}
      src={current.src}
      tempo={current.tempo}
      playhead={playhead}
      videoRef={videoRef}
      onDoubleClick={toggleFullscreen}
      className={className}
    />
  );

  const bar = <DownloadBar sessionId={sessionId} videos={videos} action={action} />;

  return (
    <div className="flex h-full flex-col gap-4 px-6 pt-4 pb-6">
      {bar}
      <div className="flex min-h-0 flex-1 gap-[min(2rem,5cqw)] [container-type:size]">
        <section
          data-download-player
          aria-label={`#${current.number} ${current.title}`}
          className="flex w-[min(340px,max(38cqw,180px),calc((100cqh_-_156px)*9/16))] shrink-0 flex-col"
        >
          <div className="relative">
            {fullscreen ? (
              <div className="aspect-[9/16] w-full rounded-xl bg-black" />
            ) : (
              player("w-full")
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Toàn màn hình"
              title="Toàn màn hình (F)"
              onClick={toggleFullscreen}
              className="absolute top-2 right-2 bg-background/70 backdrop-blur-md"
            >
              <Maximize2 />
            </Button>
          </div>
          <VideoName video={current} className="mt-3 line-clamp-2" />
          <PickButton picked={current.picked} onToggle={togglePick} className="mt-2 w-full" />
          <div className="mt-1 flex items-center text-xs whitespace-nowrap">
            <TempoMenu
              value={current.pickedTempo}
              onChange={(tempo) =>
                action.run(() =>
                  api.invoke("video:tempo", { sessionId, scriptId: current.scriptId, tempo }),
                )
              }
            />
            <Button
              variant="ghost-muted"
              size="xs"
              className="ml-auto"
              onClick={() => {
                askVideoReveal(current.scriptId);
                void openVideos({ to: "/sessions/$sessionId/videos", params: { sessionId } });
              }}
            >
              Sửa video
              <ArrowRight />
            </Button>
          </div>
          <KeyHints className="mt-2" />
        </section>

        <div className="-m-1.5 min-w-0 flex-1 overflow-y-auto p-1.5">
          <ul
            ref={grid}
            className="grid grid-cols-[repeat(auto-fill,minmax(min(148px,100%),1fr))] gap-x-1 gap-y-2"
          >
            {videos.map((video) => (
              <VideoTile
                key={video.scriptId}
                video={video}
                current={video === current}
                onOpen={() => moveTo(video)}
                onPick={() => clickTick(video)}
                onRange={() => pickRangeTo(video)}
              />
            ))}
          </ul>
        </div>
      </div>

      {fullscreen && (
        <DownloadFullscreen
          label={<VideoName video={current} />}
          position={index + 1}
          total={videos.length}
          onStep={step}
          onClose={() => setFullscreen(false)}
          returnFocus={() =>
            (fullscreenFromTile.current && tileButton(grid.current, currentId)) || true
          }
          player={player("h-full max-w-full")}
          footer={
            <>
              <PickButton
                picked={current.picked}
                onToggle={togglePick}
                className="h-11 min-w-36 rounded-full px-5 text-base"
              />
              <KeyHints className="justify-center" />
              {action.error && (
                <p className="text-xs text-destructive-foreground">{action.error}</p>
              )}
            </>
          }
        />
      )}
    </div>
  );
}

function VideoName({ video, className }: { video: OfferedVideo; className?: string }) {
  return (
    <p className={cn("text-sm font-medium", className)}>
      <span className="mr-1.5 text-muted-foreground tabular-nums">#{video.number}</span>
      {video.title}
      {video.version && (
        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
          bản {video.version}
        </span>
      )}
    </p>
  );
}

function DownloadBar({
  sessionId,
  videos,
  action,
}: {
  sessionId: string;
  videos: OfferedVideo[];
  action: ReturnType<typeof useAction>;
}) {
  const { error, run } = action;
  const [saving, setSaving] = useState(false);
  const [notSaved, setNotSaved] = useState<number[]>([]);
  const saveFolder = useSaveFolder();
  const picks = pickedVideos(videos);
  const picked = videos.filter((v) => v.picked);

  const save = () =>
    run(async () => {
      setSaving(true);
      setNotSaved([]);
      try {
        const result = await api.invoke("video:save-many", { sessionId });
        if (!result) return;
        setNotSaved(videos.filter((v) => result.failed.includes(v.scriptId)).map((v) => v.number));
      } finally {
        saveFolder.refresh();
        setSaving(false);
      }
    });

  const toggleAll = () =>
    run(() => api.invoke("video:pick", { sessionId, ...pickAllChange(videos) }));

  const setPickedTempo = (tempo: number) =>
    run(() => api.invoke("video:tempo-picked", { sessionId, tempo }));

  const message =
    notSaved.length > 0 ? `Chưa lưu được: ${notSaved.map((n) => `#${n}`).join(", ")}` : error;

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-2">
      {message && (
        <span className="min-w-0 flex-1 text-xs text-destructive-foreground">{message}</span>
      )}
      {saveFolder.folder && (
        <Button
          variant="ghost-muted"
          title={saveFolder.folder}
          aria-label="Đổi thư mục lưu"
          onClick={() => run(saveFolder.choose)}
          className="max-w-56"
        >
          <FolderOpen />
          <span className="truncate">{folderName(saveFolder.folder)}</span>
        </Button>
      )}
      <SharedTempoMenu values={picked.map((v) => v.tempo)} onChange={setPickedTempo} />
      <Button variant="outline" onClick={toggleAll}>
        {allPicked(videos) ? "Bỏ chọn tất cả" : "Chọn tất cả"}
      </Button>
      <Button disabled={picks.length === 0 || saving} onClick={save}>
        {picks.length > 0 ? `Tải ${picks.length} video` : "Tải video"}
      </Button>
    </div>
  );
}

const folderName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

function useSaveFolder() {
  const [folder, setFolder] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api
      .invoke("video:save-folder")
      .then(setFolder)
      .catch(() => setFolder(null));
  }, []);
  useEffect(refresh, [refresh]);
  const choose = async () => {
    const chosen = await api.invoke("video:choose-save-folder");
    if (chosen) setFolder(chosen);
  };
  return { folder, refresh, choose };
}

function VideoTile({
  video,
  current,
  onOpen,
  onPick,
  onRange,
}: {
  video: OfferedVideo;
  current: boolean;
  onOpen: () => void;
  onPick: () => void;
  onRange: () => void;
}) {
  const name = `#${video.number} ${video.title}`;
  return (
    <li
      data-download-tile
      data-script={video.scriptId}
      onMouseDown={(e) => {
        if (e.shiftKey) e.preventDefault();
      }}
      className="relative scroll-my-2"
    >
      <button
        type="button"
        tabIndex={current ? 0 : -1}
        aria-label={video.picked ? `${name}, đã chọn` : name}
        aria-current={current || undefined}
        onClick={(e) => (e.shiftKey ? onRange : onOpen)()}
        className={cn(
          "block w-full cursor-pointer rounded-xl p-1.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring",
          current ? "bg-foreground/8" : "hover:bg-foreground/4",
        )}
      >
        <video
          src={video.src}
          preload="metadata"
          muted
          playsInline
          className="pointer-events-none aspect-[9/16] w-full rounded-md bg-muted object-cover outline-1 -outline-offset-1 outline-foreground/10"
        />
        <p className="mt-2 line-clamp-2 px-0.5 text-[13px]/[1.35] font-medium">
          <span className="mr-1 font-normal text-muted-foreground tabular-nums">
            #{video.number}
          </span>
          {video.title}
        </p>
        <div className="mt-0.5 flex items-baseline justify-between gap-2 px-0.5 pb-0.5 text-xs text-muted-foreground tabular-nums">
          {video.seconds !== null && <span>{formatClock(video.seconds)}</span>}
          {video.savedAt && <span className="ml-auto">Đã tải</span>}
        </div>
      </button>
      <TileTick picked={video.picked} name={name} onPick={onPick} onRange={onRange} />
    </li>
  );
}
