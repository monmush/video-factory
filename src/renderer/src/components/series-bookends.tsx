import {
  BOOKEND_LABEL,
  BOOKEND_SLOTS,
  type BookendChanges,
  type BookendSlot,
  type SeriesBookends,
} from "@shared/bookends";
import { mediaUrl } from "@shared/ipc";
import { formatClock } from "@shared/video-export";
import { LoaderCircle, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { Button } from "./ui/button";

export function SeriesBookendFields({
  seriesId,
  saved,
  onChange,
  onError,
}: {
  seriesId: string;
  saved: SeriesBookends | undefined;
  onChange: (changes: BookendChanges) => Promise<unknown>;
  onError: (message: string) => void;
}) {
  const [picking, setPicking] = useState<BookendSlot | null>(null);

  const pick = async (slot: BookendSlot) => {
    setPicking(slot);
    try {
      const staged = await api.invoke("series:pick-bookend");
      if (staged) await onChange({ [slot]: { staged: staged.id } });
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setPicking(null);
    }
  };

  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {BOOKEND_SLOTS.map((slot) => {
        const clip = saved?.[slot];
        return (
          <div key={slot} className="contents">
            <span className="text-xs leading-tight text-muted-foreground">
              {BOOKEND_LABEL[slot]}
            </span>
            <div className="flex min-w-0 items-center gap-2">
              {clip ? (
                <BookendClip
                  url={mediaUrl.bookend(seriesId, clip.file)}
                  seconds={clip.seconds}
                  removeLabel={`Xóa ${BOOKEND_LABEL[slot].toLowerCase()}`}
                  onRemove={() => void onChange({ [slot]: null })}
                />
              ) : (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={picking !== null}
                  onClick={() => void pick(slot)}
                >
                  {picking === slot ? <LoaderCircle className="animate-spin" /> : <Plus />}
                  Thêm video
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BookendClip({
  url,
  seconds,
  removeLabel,
  onRemove,
}: {
  url: string;
  seconds: number;
  removeLabel: string;
  onRemove: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => void video.current?.play().catch(() => undefined);
  const pause = () => video.current?.pause();
  return (
    <div className="flex items-center gap-2" onPointerEnter={play} onPointerLeave={pause}>
      <video
        ref={video}
        key={url}
        src={url}
        muted
        loop
        playsInline
        preload="metadata"
        className="aspect-[9/16] w-10 rounded-md border bg-black object-cover"
      />
      <span className="text-xs text-muted-foreground tabular-nums">{formatClock(seconds)}</span>
      <Button
        variant="ghost-muted"
        size="icon-xs"
        aria-label={removeLabel}
        onFocus={play}
        onBlur={pause}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}
