import { formatSmallCost } from "@shared/credits";
import type { ImageTake } from "@shared/ipc";
import { type PlaceShape, placeModel } from "@shared/place-models";
import { LoaderCircle, X } from "lucide-react";
import { useId, useRef } from "react";
import { cn } from "@/lib/utils";
import type { ViewerImage } from "./image-viewer";
import { Button } from "./ui/button";

const SHAPE_ASPECT: Readonly<Record<PlaceShape, string>> = {
  "9:16": "aspect-[9/16]",
};

function takeCost(take: ImageTake): string | null {
  if (take.costUsd === undefined || take.costUsd === null) return null;
  const cost = formatSmallCost(take.costUsd);
  return take.costBilled ? cost : `~${cost}`;
}

function TakeTile({
  group,
  take,
  url,
  selected,
  locked,
  thumbRef,
  onView,
  onUse,
  onRemove,
}: {
  group: string;
  take: ImageTake;
  url: string;
  selected: boolean;
  locked: boolean;
  thumbRef: (el: HTMLImageElement | null) => void;
  onView: () => void;
  onUse: () => void;
  onRemove: () => void;
}) {
  const id = useId();
  const cost = takeCost(take);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <figure
        className={cn(
          "group relative overflow-hidden rounded-md bg-muted",
          SHAPE_ASPECT[take.shape],
          selected && "ring-2 ring-primary",
        )}
      >
        <button
          type="button"
          aria-label="Xem ảnh lớn"
          title={take.prompt || undefined}
          className="size-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={onView}
        >
          <img
            ref={thumbRef}
            src={url}
            alt=""
            className="size-full object-cover"
            draggable={false}
          />
        </button>
        <span className="absolute top-1 left-1 flex size-5 items-center justify-center rounded-full bg-background/80">
          <input
            id={id}
            type="radio"
            name={group}
            checked={selected}
            disabled={locked}
            onChange={onUse}
            aria-label="Dùng phiên bản này"
            className="size-3.5 cursor-pointer appearance-none rounded-full border border-input bg-popover outline-none checked:border-4 checked:border-primary focus-visible:ring-2 focus-visible:ring-ring"
          />
        </span>
        <Button
          variant="secondary"
          size="icon-xs"
          aria-label="Bỏ phiên bản này"
          title="Bỏ phiên bản này"
          className="absolute top-1 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          disabled={locked}
          onClick={onRemove}
        >
          <X />
        </Button>
      </figure>
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col text-2xs leading-tight">
        <span className="truncate">{placeModel(take.model).name}</span>
        {cost && <span className="text-muted-foreground tabular-nums">{cost}</span>}
      </label>
    </div>
  );
}

export function PlaceTakesGrid({
  takes,
  inUse,
  urlOf,
  making,
  locked,
  shape,
  onView,
  onUse,
  onRemove,
}: {
  takes: ImageTake[];
  inUse: string | null;
  urlOf: (take: ImageTake) => string;
  making: boolean;
  locked: boolean;
  shape: PlaceShape;
  onView: (images: ViewerImage[], index: number) => void;
  onUse: (take: ImageTake) => void;
  onRemove: (take: ImageTake) => void;
}) {
  const group = useId();
  const thumbs = useRef(new Map<string, HTMLImageElement>());
  if (!takes.length && !making) {
    return <p className="text-xs text-muted-foreground">Chưa có ảnh AI.</p>;
  }
  const view = (index: number) =>
    onView(
      takes.map((take) => ({
        url: urlOf(take),
        label: placeModel(take.model).name,
        origin: () => thumbs.current.get(take.file) ?? null,
      })),
      index,
    );
  return (
    <div role="radiogroup" aria-label="Phiên bản" className="grid grid-cols-4 gap-2">
      {making && (
        <div
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-md border border-dashed text-muted-foreground",
            SHAPE_ASPECT[shape],
          )}
        >
          <LoaderCircle className="size-4 animate-spin" />
          <span className="text-2xs">Đang tạo…</span>
        </div>
      )}
      {takes.map((take, index) => (
        <TakeTile
          key={take.file}
          group={group}
          take={take}
          url={urlOf(take)}
          selected={take.file === inUse}
          locked={locked}
          thumbRef={(el) => {
            if (el) thumbs.current.set(take.file, el);
            else thumbs.current.delete(take.file);
          }}
          onView={() => view(index)}
          onUse={() => onUse(take)}
          onRemove={() => onRemove(take)}
        />
      ))}
    </div>
  );
}
