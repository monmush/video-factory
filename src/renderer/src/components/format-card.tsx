import { type AvailableFormat, FORMATS, type Format, type FormatKind } from "@shared/formats";
import { Check, PenLine } from "lucide-react";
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

const CHOOSABLE =
  "group flex cursor-pointer flex-col gap-1.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
const TILE_PICTURE =
  "relative grid aspect-[4/5] w-full place-items-center overflow-hidden rounded-xl bg-muted text-muted-foreground transition-[scale,box-shadow] duration-200 motion-safe:group-active:scale-[0.97]";
const CHOSEN = "ring-2 ring-foreground ring-offset-2 ring-offset-card";

function FormatTile({
  title,
  picture,
  chosen,
  onChoose,
}: {
  title: string;
  picture: string | null;
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <button type="button" aria-pressed={chosen} onClick={onChoose} className={CHOOSABLE}>
      <span className={cn(TILE_PICTURE, chosen && CHOSEN)}>
        {picture ? (
          <img
            src={picture}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-[1.04]"
          />
        ) : (
          <PenLine className="size-6" strokeWidth={1.5} />
        )}
        {chosen && (
          <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background shadow-sm">
            <Check className="size-3" strokeWidth={3} />
          </span>
        )}
      </span>
      <span
        className={cn(
          "line-clamp-2 px-0.5 text-xs leading-snug text-balance",
          chosen ? "font-medium" : "text-muted-foreground group-hover:text-foreground",
        )}
      >
        {title}
      </span>
    </button>
  );
}

export const FREE_FORMAT_TITLE = "Tự do";

export function FormatPicker({
  chosen,
  onChoose,
}: {
  chosen: FormatKind | null;
  onChoose: (kind: FormatKind | null) => void;
}) {
  return (
    <div className="grid grid-cols-5 items-start gap-2.5">
      <FormatTile
        title={FREE_FORMAT_TITLE}
        picture={null}
        chosen={chosen === null}
        onChoose={() => onChoose(null)}
      />
      {FORMATS.filter((f) => f.status === "available").map((f) => (
        <FormatTile
          key={f.kind}
          title={f.title}
          picture={FORMAT_PICTURE[f.kind]}
          chosen={chosen === f.kind}
          onChoose={() => onChoose(f.kind)}
        />
      ))}
    </div>
  );
}

export function FormatSummary({ format }: { format: AvailableFormat | null }) {
  if (!format) return <span>{FREE_FORMAT_TITLE}</span>;
  return (
    <span className="flex min-w-0 items-center gap-3">
      <img
        src={FORMAT_PICTURE[format.kind]}
        alt=""
        draggable={false}
        className="h-20 w-16 shrink-0 rounded-lg object-cover"
      />
      <span className="min-w-0">
        <span className="block font-medium">{format.title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{format.description}</span>
      </span>
    </span>
  );
}

export function ComingFormatCard({ format }: { format: Format }) {
  return (
    <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-muted">
      <img
        src={FORMAT_PICTURE[format.kind]}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover brightness-[.85] grayscale-[.55]"
      />
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3.5 text-left">
        <p className="text-[15px] leading-snug font-medium text-balance text-white">
          {format.title}
        </p>
        <p className="mt-1 line-clamp-2 text-xs leading-snug text-white/65">{format.description}</p>
      </div>
      <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-black/10 ring-inset dark:ring-white/10" />
    </div>
  );
}
