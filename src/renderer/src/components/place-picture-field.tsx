import type { PixelSize } from "@shared/cost/rates";
import { formatSmallCost } from "@shared/credits";
import type { ImageRef, ImageTake, MadePlacePicture, VoiceSuggestion } from "@shared/ipc";
import {
  DEFAULT_PLACE_MODEL,
  DEFAULT_PLACE_SHAPE,
  PLACE_MODELS,
  PLACE_SHAPES,
  type PlaceModelId,
  type PlaceShape,
  placeModel,
  placePictureUsd,
} from "@shared/place-models";
import { cleanPlaceText, MAX_PLACE_PROMPT_CHARS } from "@shared/place-prompt";
import { LoaderCircle, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import type { ViewerImage } from "./image-viewer";
import { ModelPicker, type PickerGroup } from "./model-picker";
import { PlaceTakesGrid } from "./place-takes-grid";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { SettingChip } from "./ui/setting-chip";
import { Textarea } from "./ui/textarea";

const SUGGEST_AFTER_MS = 1000;

export interface PlaceReference {
  ref: ImageRef;
  url: string;
  size: PixelSize;
}

const CHANGES: readonly VoiceSuggestion[] = [
  {
    label: "Dọn sạch",
    text: "Bỏ hết người, bao bì sản phẩm và chữ, giữ nguyên mọi thứ khác.",
  },
  { label: "Buổi sáng", text: "Ánh sáng buổi sáng, nắng dịu qua cửa sổ." },
  { label: "Hoàng hôn", text: "Ánh nắng vàng cam lúc hoàng hôn." },
  { label: "Ban đêm", text: "Ban đêm, đèn trong phòng bật sáng ấm." },
  { label: "Điện ảnh", text: "Màu sắc và ánh sáng kiểu điện ảnh, vẫn đúng nơi này." },
];

const priceText = (model: PlaceModelId, shape: PlaceShape, reference?: PixelSize) =>
  `~${formatSmallCost(placePictureUsd(model, shape, reference))}`;

const pickerGroups = (shape: PlaceShape, reference?: PixelSize): PickerGroup[] => [
  {
    models: PLACE_MODELS.map((m) => ({
      id: m.id,
      name: m.name,
      price: priceText(m.id, shape, reference),
    })),
  },
];

export const loadReference = (ref: ImageRef, url: string): Promise<PlaceReference> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ ref, url, size: { width: image.naturalWidth, height: image.naturalHeight } });
    image.onerror = () => reject(new Error("Không đọc được ảnh mẫu"));
    image.src = url;
  });

export function PlacePictureField({
  name,
  description,
  disabled,
  versionsLocked,
  takes,
  inUse,
  urlOf,
  reference,
  onReferenceChange,
  onMade,
  onUse,
  onRemove,
  onView,
  onBusyChange,
}: {
  name: string;
  description: string;
  disabled?: boolean;
  versionsLocked: boolean;
  takes: ImageTake[];
  inUse: string | null;
  urlOf: (take: ImageTake) => string;
  reference: PlaceReference | null;
  onReferenceChange: (reference: PlaceReference | null) => void;
  onMade: (made: MadePlacePicture) => void;
  onUse: (take: ImageTake) => void;
  onRemove: (take: ImageTake) => void;
  onView: (images: ViewerImage[], index: number) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const suggestions = usePlaceSuggestions(name, description);
  const [typed, setTyped] = useState<string | null>(null);
  const [change, setChange] = useState("");
  const [model, setModel] = useState<PlaceModelId | null>(null);
  const shape: PlaceShape = DEFAULT_PLACE_SHAPE;
  const [making, setMaking] = useState(false);
  const [makeFailed, setMakeFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickFailed, setPickFailed] = useState<string | null>(null);
  const withReference = reference !== null;
  const shown = withReference ? change : (typed ?? "");
  const text = withReference ? change : cleanPlaceText(typed ?? "") || description;
  const canMake = withReference || cleanPlaceText(text).length > 0;
  const size = reference?.size;

  useEffect(() => onBusyChange(making || picking), [making, picking, onBusyChange]);

  const fill = (value: string) => (withReference ? setChange(value) : setTyped(value));

  const make = async () => {
    setMakeFailed(null);
    setMaking(true);
    try {
      onMade(
        await api.invoke("places:make", {
          text,
          name,
          model,
          shape,
          ...(reference ? { reference: reference.ref } : {}),
        }),
      );
    } catch (e) {
      const reason = errorMessage(e);
      setMakeFailed(reason ? `Không tạo được ảnh: ${reason}` : "Không tạo được ảnh");
    } finally {
      setMaking(false);
    }
  };

  const pickReference = async () => {
    setPicking(true);
    setPickFailed(null);
    try {
      const [staged] = await api.invoke("assets:pick-images");
      if (staged) {
        onReferenceChange(await loadReference({ source: "staged", id: staged.id }, staged.url));
      }
    } catch (e) {
      setPickFailed(errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor="place-picture-text" className="font-medium">
        Ảnh AI
      </label>
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-xs text-muted-foreground">Ảnh mẫu</span>
        {reference ? (
          <span className="relative">
            <img
              src={reference.url}
              alt=""
              className="h-12 w-9 rounded-md bg-muted object-cover"
              draggable={false}
            />
            <Button
              variant="secondary"
              size="icon-xs"
              aria-label="Bỏ ảnh mẫu"
              title="Bỏ ảnh mẫu"
              className="absolute -top-1.5 -right-1.5 size-4.5 rounded-full [&_svg]:size-3"
              disabled={disabled || making}
              onClick={() => onReferenceChange(null)}
            >
              <X />
            </Button>
          </span>
        ) : (
          <Button
            variant="outline"
            size="xs"
            disabled={disabled || picking || making}
            onClick={pickReference}
          >
            {picking ? <LoaderCircle className="animate-spin" /> : <Upload />}
            Tải ảnh mẫu
          </Button>
        )}
      </div>
      {pickFailed && <span className="text-xs text-destructive-foreground">{pickFailed}</span>}
      <Textarea
        id="place-picture-text"
        rows={2}
        className="field-sizing-content max-h-40 min-h-16"
        maxLength={MAX_PLACE_PROMPT_CHARS}
        value={shown}
        placeholder={
          withReference
            ? "Muốn đổi gì? Để trống để giữ nguyên."
            : description.trim()
              ? "Để trống để tạo theo mô tả ở trên."
              : "Tả nơi này: ở đâu, ánh sáng, đồ vật…"
        }
        disabled={disabled}
        onChange={(e) =>
          withReference ? setChange(e.target.value) : setTyped(e.target.value || null)
        }
      />
      {(withReference ? CHANGES : suggestions).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Gợi ý</span>
          {(withReference ? CHANGES : suggestions).map((s) => (
            <Button
              key={s.text}
              variant="outline"
              size="xs"
              disabled={disabled}
              title={s.text}
              onClick={() => fill(s.text)}
            >
              {s.label}
            </Button>
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ModelPicker
            value={model}
            onChange={(id) => setModel(id === null ? null : (id as PlaceModelId))}
            auto={{
              name: placeModel(DEFAULT_PLACE_MODEL).name,
              price: priceText(DEFAULT_PLACE_MODEL, shape, size),
            }}
            groups={pickerGroups(shape, size)}
            disabled={disabled}
          />
          <SettingChip label="Tỉ lệ" value={shape} readOnly={PLACE_SHAPES.length < 2} />
        </div>
        <HoldButton
          tone="outline"
          size="sm"
          className="shrink-0"
          disabled={disabled || making || versionsLocked || !canMake}
          onHold={make}
        >
          Giữ để tạo ảnh
          <ButtonPrice>{priceText(model ?? DEFAULT_PLACE_MODEL, shape, size)}</ButtonPrice>
        </HoldButton>
      </div>
      {makeFailed && <span className="text-xs text-destructive-foreground">{makeFailed}</span>}
      <span className="mt-1 text-xs text-muted-foreground">Phiên bản</span>
      <PlaceTakesGrid
        takes={takes}
        inUse={inUse}
        urlOf={urlOf}
        making={making}
        locked={versionsLocked || Boolean(disabled)}
        shape={shape}
        onView={onView}
        onUse={onUse}
        onRemove={onRemove}
      />
    </div>
  );
}

function usePlaceSuggestions(name: string, description: string) {
  const [list, setList] = useState<VoiceSuggestion[]>([]);
  const asked = useRef<string | null>(null);
  const opened = useRef(true);
  const wanted = JSON.stringify([name.trim(), description.trim()]);

  useEffect(() => {
    const first = opened.current;
    opened.current = false;
    const [askedName, askedDescription] = JSON.parse(wanted) as [string, string];
    if (!askedName && !askedDescription) return;
    const ask = () => {
      if (asked.current === wanted) return;
      asked.current = wanted;
      api
        .invoke("places:suggest", { name: askedName, description: askedDescription })
        .then((found) => {
          if (asked.current === wanted) setList(found);
        })
        .catch(() => {
          if (asked.current === wanted) setList([]);
        });
    };
    if (first) {
      ask();
      return;
    }
    const timer = window.setTimeout(ask, SUGGEST_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [wanted]);

  return list;
}
