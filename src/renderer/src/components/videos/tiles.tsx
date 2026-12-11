import { mediaUrl } from "@shared/ipc";
import { modelName } from "@shared/models";
import { readSegmentOf } from "@shared/redo-targets";
import { lineBlocked } from "@shared/refused-words";
import { sceneNotes } from "@shared/scene-notes";
import { READ_LABEL } from "@shared/speech-reading";
import {
  failedSegmentAt,
  frameFor,
  frameModelId,
  type JobShot,
  jobPhase,
  segmentAnchor,
  type VideoJob,
} from "@shared/video-job";
import { Maximize2, Pencil, RotateCw, TriangleAlert } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { cn } from "@/lib/utils";
import { agentWork } from "@/lib/wow-mode";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { otherModelOf } from "./shot-models";

interface Still {
  file: string;
  shots: number[];
  model?: string;
}

export function stillsOf(job: VideoJob): Still[] {
  const stills: Still[] = [];
  for (const shot of job.shots) {
    const frame = frameFor(job, shot);
    const file = frame?.file;
    if (!frame || !file) continue;
    const still = stills.find((s) => s.file === file);
    if (still) {
      still.shots.push(shot.index);
      continue;
    }
    const model =
      frame.source === "generated" ? modelName("image", frameModelId(job, frame)) : undefined;
    stills.push({ file, shots: [shot.index], ...(model ? { model } : {}) });
  }
  return stills;
}

export function AssembleBar({ job }: { job: VideoJob }) {
  return (
    <div className="mt-3.5 h-1 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full bg-foreground transition-[width] duration-500"
        style={{ width: `${(job.assembleProgress ?? 0) * 100}%` }}
      />
    </div>
  );
}

function Viewable({
  onView,
  className,
  children,
  ...pointer
}: {
  onView: () => void;
  className?: string;
  children: ReactNode;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  return (
    <div className={cn("group/view relative", className)} {...pointer}>
      {children}
      <button
        type="button"
        aria-label="Xem ảnh"
        title="Xem ảnh"
        className="absolute top-1 left-1 grid size-5 cursor-zoom-in place-items-center rounded-full bg-black/60 text-white opacity-0 outline-none group-focus-within/view:opacity-100 group-hover/view:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onView}
      >
        <Maximize2 className="size-3" aria-hidden />
      </button>
    </div>
  );
}

export function ShotTile({
  job,
  shot,
  selected,
  again,
  words,
  onPick,
  onView,
  thumbRef,
}: {
  job: VideoJob;
  shot: JobShot;
  selected?: boolean;
  again?: boolean;
  words?: string;
  onPick?: () => void;
  onView: () => void;
  thumbRef: (el: HTMLElement | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = frameFor(job, shot);
  const url = (file: string) => mediaUrl.video(job.sessionId, job.scriptId, file);
  const image = frame?.file ? url(frame.file) : null;
  const drawing = !frame?.file && job.status === "running" && jobPhase(job) === "frames";
  const failedSpeech = failedSegmentAt(job, shot.index);
  const speechFailed = Boolean(failedSpeech);
  const wordsRefused = Boolean(failedSpeech && lineBlocked(failedSpeech));
  const speaking = (job.segments ?? []).some(
    (s) =>
      s.state === "rendering" && s.swap?.state !== "stopped" && segmentAnchor(s) === shot.index,
  );
  const rendering = shot.state === "rendering" || speaking;
  const shotWork = `shot:${job.scriptId}:${shot.index}`;
  const number = (
    <span
      className={cn(
        "absolute top-1 left-1.5 text-2xs tabular-nums",
        image
          ? "text-white [text-shadow:0_1px_2px_#000] group-focus-within/view:opacity-0 group-hover/view:opacity-0"
          : "text-muted-foreground",
      )}
    >
      {shot.index + 1}
    </span>
  );
  const notes = sceneNotes(job, shot);
  const other = otherModelOf(job, shot);
  const labels = [readSegmentOf(job, shot) ? READ_LABEL : null, other].filter(
    (label): label is string => Boolean(label),
  );
  const topMarks = labels.length > 0 && (
    <span
      className={cn(
        "absolute top-5 left-1 flex max-w-[calc(100%-0.5rem)] flex-col items-start gap-0.5",
        image && "group-focus-within/view:opacity-0 group-hover/view:opacity-0",
      )}
    >
      {labels.map((label) => (
        <span
          key={label}
          title={label}
          className="max-w-full truncate rounded-full bg-black/60 px-1.5 py-0.5 text-2xs leading-none text-white"
        >
          {label}
        </span>
      ))}
    </span>
  );
  const notesMark = notes.length > 0 && <NotesMark notes={notes} />;
  const spoken = words ?? shot.text;
  const caption = (
    <span
      title={spoken}
      className={cn(
        "absolute inset-x-0 bottom-0 line-clamp-4 bg-linear-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1.5 text-2xs leading-snug text-white",
        notesMark && "pr-6",
      )}
    >
      {spoken}
    </span>
  );
  const againMark = again && (
    <span className="absolute top-1 right-1 z-[1] inline-flex items-center gap-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-2xs text-background">
      <RotateCw className="size-2.5" aria-hidden />
      Làm lại
    </span>
  );
  const reusedMark = (frame?.source === "material" || shot.reused) && (
    <span
      title="Lấy từ tư liệu của series"
      className={cn(
        "absolute top-1 right-1 rounded-full bg-black/60 px-1.5 py-0.5 text-2xs leading-none text-white",
        onPick && !selected && "group-hover/tile:hidden group-focus-visible/tile:hidden",
      )}
    >
      Dùng lại
    </span>
  );
  const redoMark = onPick && !selected && !again && (
    <span
      aria-hidden
      className="absolute top-1 right-1 hidden items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-2xs text-white group-hover/tile:inline-flex group-focus-visible/tile:inline-flex"
    >
      <RotateCw className="size-2.5" />
      Làm lại
    </span>
  );
  const base = cn(
    "relative block aspect-[9/16] w-full overflow-hidden rounded-[10px] border bg-muted",
    selected && "ring-2 ring-ring ring-offset-1 ring-offset-card",
    again && !selected && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-card",
  );

  if (job.packedAt && image) {
    return (
      <Viewable onView={onView}>
        <div className={base}>
          <img
            ref={thumbRef}
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
          {number}
          {topMarks}
          {reusedMark}
          {caption}
        </div>
        {notesMark}
      </Viewable>
    );
  }

  if (shot.state === "done" && shot.clip && !job.packedAt) {
    const play = () => void video.current?.play().catch(() => undefined);
    const pause = () => video.current?.pause();
    const main = (
      <button
        type="button"
        className={cn(base, "group/tile cursor-pointer text-left")}
        title={`Cảnh ${shot.index + 1}`}
        onFocus={play}
        onBlur={pause}
        aria-pressed={onPick ? Boolean(selected) : undefined}
        onClick={() => (onPick ? onPick() : video.current?.paused ? play() : pause())}
      >
        <video
          ref={(el) => {
            video.current = el;
            thumbRef(el);
          }}
          src={url(shot.clip)}
          poster={image ?? undefined}
          muted
          loop
          playsInline
          preload="none"
          className="size-full object-cover"
        />
        {number}
        {topMarks}
        {reusedMark}
        {redoMark}
        {againMark}
        {caption}
      </button>
    );
    return image ? (
      <Viewable onView={onView} onPointerEnter={play} onPointerLeave={pause}>
        {main}
        {notesMark}
      </Viewable>
    ) : (
      <div className="relative" onPointerEnter={play} onPointerLeave={pause}>
        {main}
        {notesMark}
      </div>
    );
  }

  if (!image) {
    return (
      <div
        className={cn(base, shot.end === undefined && "border-dashed", drawing && "shimmer")}
        {...agentWork(shotWork, drawing && `Vẽ cảnh ${shot.index + 1}`, "artist")}
      >
        {number}
        <span className="absolute inset-0 overflow-hidden px-1.5 pt-5 pb-1.5 text-2xs leading-snug text-muted-foreground">
          {shot.text}
        </span>
        {notesMark}
      </div>
    );
  }

  if (job.status === "review" && onPick) {
    return (
      <Viewable onView={onView}>
        <button
          type="button"
          className={cn(base, "group/tile cursor-pointer text-left")}
          title={`Cảnh ${shot.index + 1}`}
          aria-pressed={Boolean(selected)}
          onClick={onPick}
        >
          <img
            ref={thumbRef}
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
          {number}
          {topMarks}
          {reusedMark}
          {redoMark}
          {againMark}
          {caption}
        </button>
        {notesMark}
      </Viewable>
    );
  }

  return (
    <Viewable onView={onView}>
      <div
        className={cn(base, shot.state === "stopped" && "opacity-40")}
        {...agentWork(shotWork, rendering && `Quay cảnh ${shot.index + 1}`, "camera")}
      >
        <img
          ref={thumbRef}
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn("size-full object-cover", !rendering && "opacity-60 grayscale-[0.6]")}
        />
        {rendering && (
          <span className="absolute inset-0 animate-[shimmer_1.6s_linear_infinite] bg-[length:250%_100%] bg-[linear-gradient(100deg,transparent_30%,rgb(255_255_255/0.45)_50%,transparent_70%)]" />
        )}
        {number}
        {topMarks}
        {reusedMark}
        {caption}
        {(shot.state === "failed" || speechFailed) && onPick && (
          <span className="absolute inset-0 grid place-items-center bg-black/30">
            <Button variant="outline" size="xs" aria-pressed={Boolean(selected)} onClick={onPick}>
              {wordsRefused ? <Pencil /> : <RotateCw />}
              {wordsRefused ? "Đổi lời" : "Thử lại"}
            </Button>
          </span>
        )}
        {notesMark}
      </div>
    </Viewable>
  );
}

function NotesMark({ notes }: { notes: string[] }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" />}
        aria-label={notes.join(" ")}
        className="absolute right-1 bottom-1 z-10 grid size-5 cursor-default place-items-center rounded-full bg-black/60 text-warning outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <TriangleAlert className="size-3" aria-hidden />
      </TooltipTrigger>
      <TooltipPopup side="top" align="end" className="max-w-64 space-y-1 text-xs">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </TooltipPopup>
    </Tooltip>
  );
}
