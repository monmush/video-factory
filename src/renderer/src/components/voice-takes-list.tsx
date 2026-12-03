import { formatSmallCost } from "@shared/credits";
import type { VoiceTake } from "@shared/ipc";
import { DEFAULT_VOICE_MODEL, voiceModel } from "@shared/voice-models";
import { LoaderCircle, Play, Square, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export type Player = ReturnType<typeof usePlayer>;

export function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const current = useRef<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    current.current = null;
    setPlaying(null);
  }, []);

  const toggle = useCallback(
    (url: string) => {
      const wasPlaying = current.current === url;
      stop();
      if (wasPlaying) return;
      const clip = new Audio(url);
      clip.onended = () => {
        if (audio.current === clip) stop();
      };
      audio.current = clip;
      current.current = url;
      setPlaying(url);
      clip.play().catch(() => {
        if (audio.current === clip) stop();
      });
    },
    [stop],
  );

  useEffect(() => () => audio.current?.pause(), []);

  return { playing, toggle, stop };
}

const takeName = (take: VoiceTake) =>
  take.source === "upload" ? "Tệp tải lên" : voiceModel(take.model ?? DEFAULT_VOICE_MODEL).name;

function takeCost(take: VoiceTake): string | null {
  if (take.source !== "made" || take.costUsd === undefined || take.costUsd === null) return null;
  const cost = formatSmallCost(take.costUsd);
  return take.costBilled ? cost : `~${cost}`;
}

function TakeRow({
  group,
  take,
  url,
  selected,
  player,
  onUse,
  onRemove,
}: {
  group: string;
  take: VoiceTake;
  url: string | undefined;
  selected: boolean;
  player: Player;
  onUse: () => void;
  onRemove: () => void;
}) {
  const id = useId();
  const playing = url !== undefined && player.playing === url;
  const cost = takeCost(take);
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1 rounded-md py-0.5 pr-0.5 pl-1",
        selected && "bg-accent",
      )}
    >
      <span className="flex size-6 shrink-0 items-center justify-center">
        <input
          id={id}
          type="radio"
          name={group}
          checked={selected}
          onChange={onUse}
          className="size-3.5 cursor-pointer appearance-none rounded-full border border-input bg-popover outline-none checked:border-4 checked:border-primary focus-visible:ring-2 focus-visible:ring-ring"
        />
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={playing ? "Dừng" : "Nghe thử"}
        disabled={url === undefined}
        onClick={() => url && player.toggle(url)}
      >
        {playing ? <Square className="fill-current" /> : <Play />}
      </Button>
      <label
        htmlFor={id}
        title={take.text}
        className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 text-xs"
      >
        <span className="truncate">{takeName(take)}</span>
        {take.preset && (
          <span className="min-w-0 shrink truncate text-muted-foreground">{take.preset}</span>
        )}
      </label>
      {cost && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{cost}</span>}
      <Button
        variant="ghost-muted"
        size="icon-xs"
        aria-label="Bỏ phiên bản này"
        title="Bỏ phiên bản này"
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}

export function VoiceTakesList({
  takes,
  inUse,
  urls,
  making,
  player,
  onUse,
  onRemove,
}: {
  takes: VoiceTake[];
  inUse: string | null;
  urls: Record<string, string | null>;
  making: boolean;
  player: Player;
  onUse: (file: string) => void;
  onRemove: (take: VoiceTake) => void;
}) {
  const group = useId();
  const listed = takes.filter((t) => urls[t.file] !== null);
  if (!listed.length && !making) {
    return (
      <p className="text-xs text-muted-foreground">Chưa có giọng. Video đầu tiên sẽ tự tạo.</p>
    );
  }
  return (
    <div role="radiogroup" aria-label="Phiên bản" className="flex min-w-0 flex-col gap-0.5">
      {making && (
        <span className="flex items-center gap-1.5 py-1 pl-2.5 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          Đang tạo giọng…
        </span>
      )}
      {listed.map((take) => (
        <TakeRow
          key={take.file}
          group={group}
          take={take}
          url={urls[take.file] ?? undefined}
          selected={take.file === inUse}
          player={player}
          onUse={() => onUse(take.file)}
          onRemove={() => onRemove(take)}
        />
      ))}
    </div>
  );
}
