import type { Format, FormatKind } from "@shared/formats";
import { Check } from "lucide-react";
import animationPicture from "@/assets/formats/animation.webp";
import dialoguePicture from "@/assets/formats/dialogue.webp";
import episodesPicture from "@/assets/formats/episodes.webp";
import facelessPicture from "@/assets/formats/faceless.webp";
import hostPicture from "@/assets/formats/host.webp";
import narratedPicture from "@/assets/formats/narrated.webp";
import presenterPicture from "@/assets/formats/presenter.webp";
import productPicture from "@/assets/formats/product.webp";
import { cn } from "@/lib/utils";

const FORMAT_PICTURE: Record<FormatKind, string> = {
  dialogue: dialoguePicture,
  presenter: presenterPicture,
  narrated: narratedPicture,
  product: productPicture,
  host: hostPicture,
  episodes: episodesPicture,
  faceless: facelessPicture,
  animation: animationPicture,
};

const CARD = "relative aspect-[3/4] overflow-hidden rounded-2xl bg-muted";
const CHOOSABLE =
  "cursor-pointer outline-none transition-[scale,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:active:scale-[0.985]";
const CHOSEN = "ring-2 ring-foreground ring-offset-2 ring-offset-background";

function CardFace({ format, coming }: { format: Format; coming: boolean }) {
  return (
    <>
      <img
        src={FORMAT_PICTURE[format.kind]}
        alt=""
        draggable={false}
        className={cn(
          "absolute inset-0 size-full object-cover",
          coming
            ? "brightness-[.85] grayscale-[.55]"
            : "motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-[1.04]",
        )}
      />
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3.5 text-left">
        <p className="text-[15px] leading-snug font-medium text-balance text-white">
          {format.title}
        </p>
        <p
          className={cn(
            "mt-1 line-clamp-2 text-xs leading-snug",
            coming ? "text-white/65" : "text-white/75",
          )}
        >
          {format.description}
        </p>
      </div>
      <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-black/10 ring-inset dark:ring-white/10" />
    </>
  );
}

export function FormatCard({
  format,
  chosen,
  onChoose,
}: {
  format: Format;
  chosen: boolean;
  onChoose: () => void;
}) {
  if (format.status === "coming") {
    return (
      <div className={CARD}>
        <CardFace format={format} coming />
        <span className="absolute top-2.5 left-2.5 rounded-full bg-black/45 px-2 py-0.5 text-2xs font-medium text-white/90 backdrop-blur-sm">
          Sắp ra mắt
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={cn(CARD, "group", CHOOSABLE, chosen && CHOSEN)}
    >
      <CardFace format={format} coming={false} />
      {chosen && (
        <span className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-white text-black shadow-sm">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

export function FreeFormatRow({ chosen, onChoose }: { chosen: boolean; onChoose: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left",
        CHOOSABLE,
        chosen ? cn("border-transparent bg-muted", CHOSEN) : "hover:bg-muted/60",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug font-medium">Tự do</span>
        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
          Tự mô tả series theo ý bạn.
        </span>
      </span>
      {chosen && (
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground text-background shadow-sm">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}
