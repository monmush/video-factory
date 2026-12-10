import { Check } from "lucide-react";
import { type RefObject, useRef } from "react";
import { cn } from "@/lib/utils";
import { PLAYER_FRAME, playAtTempo } from "@/lib/video-playback";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";

export interface Playhead {
  src: string;
  time: number;
  playing: boolean;
}

const playheadOf = (src: string, video: HTMLVideoElement): Playhead => ({
  src,
  time: video.currentTime,
  playing: !video.paused && !video.ended,
});

export function DownloadPlayer({
  src,
  tempo,
  playhead,
  videoRef,
  onDoubleClick,
  className,
}: {
  src: string;
  tempo: number;
  playhead: RefObject<Playhead | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  onDoubleClick: () => void;
  className?: string;
}) {
  const loaded = useRef(false);
  const tracked = () => playhead.current === null || playhead.current.src === src;
  const claim = (video: HTMLVideoElement) => {
    if (loaded.current && video.isConnected) playhead.current = playheadOf(src, video);
  };
  const remember = (video: HTMLVideoElement) => {
    if (tracked()) claim(video);
  };
  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: subtitles are burned into the video */}
      <video
        ref={(node) => {
          if (!node) return;
          videoRef.current = node;
          playAtTempo(node, tempo);
          return () => {
            if (loaded.current && tracked()) playhead.current = playheadOf(src, node);
            if (videoRef.current === node) videoRef.current = null;
          };
        }}
        src={src}
        onLoadedMetadata={(e) => {
          const video = e.currentTarget;
          playAtTempo(video, tempo);
          const resume = playhead.current;
          loaded.current = true;
          if (resume?.src !== src) {
            if (!video.paused) claim(video);
            return;
          }
          video.currentTime = Math.min(resume.time, video.duration);
          if (resume.playing) video.play().catch(() => undefined);
        }}
        onPlay={(e) => claim(e.currentTarget)}
        onPause={(e) => remember(e.currentTarget)}
        onSeeked={(e) => remember(e.currentTarget)}
        onTimeUpdate={(e) => remember(e.currentTarget)}
        onDoubleClick={(e) => {
          e.preventDefault();
          onDoubleClick();
        }}
        controls
        controlsList="nofullscreen nodownload noplaybackrate"
        disablePictureInPicture
        playsInline
        preload="metadata"
        className={cn(
          PLAYER_FRAME,
          "[&::-webkit-media-controls-fullscreen-button]:hidden",
          className,
        )}
      />
    </>
  );
}

export function PickButton({
  picked,
  onToggle,
  className,
}: {
  picked: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <Button
      variant={picked ? "secondary" : "outline"}
      aria-pressed={picked}
      onClick={onToggle}
      className={className}
    >
      {picked && <Check aria-hidden strokeWidth={3} />}
      {picked ? "Đã chọn" : "Chọn"}
    </Button>
  );
}

export function RowTick({
  picked,
  name,
  onPick,
  onRange,
}: {
  picked: boolean;
  name: string;
  onPick: () => void;
  onRange: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={name}
      onClick={(e) => (e.shiftKey ? onRange : onPick)()}
      className="group/tick flex size-7 cursor-pointer items-center justify-center justify-self-end rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-[5px] border transition-colors duration-150",
          picked
            ? "border-foreground bg-foreground text-background"
            : "border-foreground/30 bg-background group-hover/tick:border-foreground/60",
        )}
      >
        <Check
          aria-hidden
          strokeWidth={3}
          className={cn(
            "size-3.5 transition-[opacity,scale] duration-150",
            picked ? "scale-100 opacity-100" : "scale-50 opacity-0",
          )}
        />
      </span>
    </button>
  );
}

export function KeyHints({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground",
        className,
      )}
    >
      <span className="flex items-center gap-1 whitespace-nowrap">
        <Kbd>←</Kbd>
        <Kbd>→</Kbd>
        <span className="ml-0.5">Chuyển video</span>
      </span>
      <span className="flex items-center gap-1 whitespace-nowrap">
        <Kbd>Enter</Kbd>
        <span className="ml-0.5">Chọn</span>
      </span>
    </p>
  );
}
