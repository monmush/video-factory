import type { PlaceFinding, StagedImage } from "@shared/ipc";
import { findingLabel } from "@shared/place-check";
import type { ViewerImage } from "../image-viewer";
import { Button } from "../ui/button";
import type { DraftImage } from "./draft-image";

export type CleanReview = {
  key: string;
  image: StagedImage;
  check: PlaceFinding | null;
  note: string | null;
};

export function ReviewCard({
  review,
  original,
  thumbRef,
  onView,
  onDiscard,
  onAccept,
}: {
  review: CleanReview;
  original: DraftImage;
  thumbRef: (id: string) => (el: HTMLImageElement | null) => void;
  onView: (images: Omit<ViewerImage, "origin">[], index: number) => void;
  onDiscard: () => void;
  onAccept: () => void;
}) {
  const pair: Omit<ViewerImage, "origin">[] = [
    { url: original.url, label: "Ảnh gốc" },
    { url: review.image.url, label: "Ảnh đã làm sạch" },
  ];
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-background p-2">
      <div className="grid grid-cols-2 gap-2">
        {pair.map((image, n) => (
          <button
            key={image.url}
            type="button"
            aria-label="Xem ảnh lớn"
            className="relative cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onView(pair, n)}
          >
            <img
              ref={thumbRef(`review:${image.url}`)}
              src={image.url}
              alt=""
              className="aspect-[4/3] w-full rounded-md bg-muted object-contain"
              draggable={false}
            />
            {n === 1 && (
              <span className="absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs font-medium text-white">
                AI
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-col text-xs">
          {findingLabel(review.check) && (
            <span className="text-warning-foreground">{findingLabel(review.check)}</span>
          )}
          {review.note && <span className="text-muted-foreground">{review.note}</span>}
        </span>
        <Button variant="ghost-muted" size="sm" onClick={onDiscard}>
          Bỏ
        </Button>
        <Button size="sm" onClick={onAccept}>
          Dùng ảnh này
        </Button>
      </div>
    </div>
  );
}
