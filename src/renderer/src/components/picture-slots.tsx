import { MAX_CHARACTER_IMAGES } from "@shared/ipc";
import { LoaderCircle, Plus, X } from "lucide-react";
import { type DragEvent, type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";

export interface SlotPicture {
  key: string;
  url: string;
  transparent?: boolean;
}

const SLOT = "w-full";
const EMPTY_SLOT_ASPECT = "aspect-[9/16]";
const EMPTY_SLOT_KEYS = Array.from({ length: MAX_CHARACTER_IMAGES }, (_, n) => `empty-${n}`);
const overlay =
  "cursor-pointer rounded-md bg-black/60 px-1.5 py-0.5 text-2xs font-medium text-white outline-none transition-colors hover:bg-black/85 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50";

export function PictureSlots<T extends SlotPicture>({
  pictures,
  referenceKey,
  pending,
  canAdd,
  adding,
  locked,
  onAdd,
  onDropFiles,
  onView,
  onRemove,
  onMakeMain,
  onUseAsReference,
  thumbRef,
  badge,
  busy,
  below,
}: {
  pictures: T[];
  referenceKey: string | null;
  pending: boolean;
  canAdd: boolean;
  adding: boolean;
  locked: boolean;
  onAdd: () => void;
  onDropFiles: (files: File[]) => void;
  onView: (index: number) => void;
  onRemove: (key: string) => void;
  onMakeMain: (key: string) => void;
  onUseAsReference: (key: string) => void;
  thumbRef: (key: string) => (el: HTMLImageElement | null) => void;
  badge?: (picture: T) => ReactNode;
  busy?: (picture: T) => boolean;
  below?: (picture: T) => ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const empties = Math.max(0, MAX_CHARACTER_IMAGES - pictures.length - (pending ? 1 : 0));

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (canAdd) onDropFiles([...event.dataTransfer.files]);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drop target only; the slots inside are the interactive parts
    <div
      className={cn(
        "grid grid-cols-[repeat(4,minmax(0,10.5rem))] items-start gap-3 rounded-xl transition-colors",
        dragging && "bg-accent",
      )}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        if (canAdd) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {pictures.map((picture, index) => {
        const isReference = picture.key === referenceKey;
        const working = busy?.(picture) ?? false;
        return (
          <div key={picture.key} className={cn("flex min-w-0 flex-col gap-1.5", SLOT)}>
            <figure
              className={cn(
                "relative overflow-hidden rounded-lg border",
                picture.transparent ? "bg-checker" : "bg-muted",
                isReference && "outline-2 outline-offset-2 outline-foreground",
              )}
            >
              <button
                type="button"
                aria-label="Xem ảnh lớn"
                className="block w-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => onView(index)}
              >
                <img
                  ref={thumbRef(picture.key)}
                  src={picture.url}
                  alt=""
                  className="block max-h-64 w-full object-contain"
                  draggable={false}
                />
              </button>
              {index === 0 && (
                <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-2xs font-medium text-white">
                  Ảnh chính
                </span>
              )}
              <span className="absolute top-1.5 right-1.5 flex items-center gap-1">
                {badge?.(picture)}
                <button
                  type="button"
                  aria-label="Bỏ ảnh"
                  title="Bỏ ảnh"
                  className={cn(overlay, "grid size-5 place-items-center p-0")}
                  disabled={locked || working}
                  onClick={() => onRemove(picture.key)}
                >
                  <X className="size-3" />
                </button>
              </span>
              <span className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap gap-1">
                {!isReference && (
                  <button
                    type="button"
                    className={overlay}
                    disabled={locked}
                    onClick={() => onUseAsReference(picture.key)}
                  >
                    Làm mẫu
                  </button>
                )}
                {index > 0 && (
                  <button
                    type="button"
                    className={overlay}
                    disabled={locked}
                    onClick={() => onMakeMain(picture.key)}
                  >
                    Đặt chính
                  </button>
                )}
              </span>
              {working && (
                <span className="absolute inset-0 grid place-items-center bg-background/60">
                  <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
                </span>
              )}
            </figure>
            {below?.(picture)}
          </div>
        );
      })}
      {pending && (
        <div
          className={cn(
            "grid animate-pulse place-items-center rounded-lg border bg-muted text-xs text-muted-foreground",
            SLOT,
            EMPTY_SLOT_ASPECT,
          )}
        >
          Đang tạo…
        </div>
      )}
      {EMPTY_SLOT_KEYS.slice(0, empties).map((key, n) => (
        <button
          key={key}
          type="button"
          aria-label="Tải ảnh lên"
          disabled={!canAdd}
          onClick={onAdd}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent",
            SLOT,
            EMPTY_SLOT_ASPECT,
          )}
        >
          {n === 0 &&
            (adding ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <>
                <Plus className="size-4" />
                <span className="text-xs">Tải ảnh lên</span>
              </>
            ))}
        </button>
      ))}
    </div>
  );
}
