import type { PixelSize } from "@shared/cost/rates";
import { formatSmallCost } from "@shared/credits";
import type { CoreAngle, ImageRef, MadePicture } from "@shared/ipc";
import { inGroups, RECOMMENDED_LABEL } from "@shared/model-groups";
import { type DescribeMode, holdBlock, warnsOfNewSubject } from "@shared/picture-composer";
import {
  DEFAULT_PICTURE_MODEL,
  DEFAULT_PICTURE_SHAPE,
  PICTURE_MODELS,
  PICTURE_SHAPES,
  type PictureModelId,
  type PictureShape,
  pictureModel,
  picturePriceUsd,
} from "@shared/picture-models";
import {
  changesFor,
  MAX_PICTURE_PROMPT_CHARS,
  type PictureChange,
  type PictureKind,
  type PlaceChange,
} from "@shared/picture-prompt";
import { LoaderCircle, Plus, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ANGLE_LABELS, PLACE_CHANGE_LABELS } from "@/lib/asset-kinds";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { ModelPicker, type PickerGroup } from "./model-picker";
import { PromptBox } from "./prompt-box";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./ui/menu";
import { SettingChip } from "./ui/setting-chip";

export interface PictureReference {
  ref: ImageRef;
  url: string;
}

const COPY: Readonly<Record<PictureKind, { placeholder: string; newSubject: string }>> = {
  environment: {
    placeholder: "Miêu tả bối cảnh để tạo ảnh, hoặc tải ảnh lên để AI viết mô tả",
    newSubject: "Không có ảnh mẫu: ảnh mới sẽ là một nơi khác.",
  },
  character: {
    placeholder: "Miêu tả người để tạo ảnh, hoặc tải ảnh lên để AI viết mô tả",
    newSubject: "Không có ảnh mẫu: ảnh mới sẽ là một người khác.",
  },
};

const DESCRIBE_LABEL: Readonly<Record<DescribeMode, string>> = {
  "more-detail": "Viết chi tiết hơn",
  "from-pictures": "Viết mô tả từ ảnh",
};

const changeLabel = (change: PictureChange) =>
  change in PLACE_CHANGE_LABELS
    ? PLACE_CHANGE_LABELS[change as PlaceChange]
    : ANGLE_LABELS[change as CoreAngle];

const isAngle = (kind: PictureKind, change: PictureChange | null): change is CoreAngle =>
  kind === "character" && change !== null;

function priceText(model: PictureModelId, shape: PictureShape, reference?: PixelSize) {
  const price = formatSmallCost(picturePriceUsd(model, shape, reference));
  return pictureModel(model).billedByTokens ? `~${price}` : price;
}

const UNKNOWN_PRICE = "…";

const sizes = new Map<string, PixelSize>();

function useImageSize(url: string | undefined): PixelSize | null {
  const [size, setSize] = useState<PixelSize | null>(() => (url ? (sizes.get(url) ?? null) : null));
  useEffect(() => {
    if (!url) return setSize(null);
    const known = sizes.get(url);
    if (known) return setSize(known);
    setSize(null);
    let live = true;
    const image = new Image();
    image.onload = () => {
      const read = { width: image.naturalWidth, height: image.naturalHeight };
      sizes.set(url, read);
      if (live) setSize(read);
    };
    image.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return size;
}

function ShapePicker({
  value,
  onChange,
  disabled,
}: {
  value: PictureShape;
  onChange: (shape: PictureShape) => void;
  disabled?: boolean;
}) {
  return (
    <Menu>
      <MenuTrigger disabled={disabled} render={<SettingChip label="Tỉ lệ" value={value} />} />
      <MenuPopup align="start">
        <MenuRadioGroup value={value} onValueChange={(shape) => onChange(shape as PictureShape)}>
          {PICTURE_SHAPES.map((shape) => (
            <MenuRadioItem key={shape} value={shape}>
              {shape}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

export interface DescribeControl {
  mode: DescribeMode | null;
  running: boolean;
  paid: boolean;
  canUndo: boolean;
  onRun: () => void;
  onUndo: () => void;
}

export function PictureComposer({
  kind,
  name,
  description,
  onDescriptionChange,
  pictures,
  reference,
  onOutsideReference,
  onClearReference,
  locked,
  onMade,
  onBusyChange,
  describe,
}: {
  kind: PictureKind;
  name: string;
  description: string;
  onDescriptionChange: (text: string) => void;
  pictures: number;
  reference: PictureReference | null;
  onOutsideReference: (reference: PictureReference) => void;
  onClearReference: () => void;
  locked: boolean;
  onMade: (made: MadePicture, angle: CoreAngle | undefined) => void;
  onBusyChange: (busy: { making: boolean; picking: boolean }) => void;
  describe: DescribeControl;
}) {
  const copy = COPY[kind];
  const [model, setModel] = useState<PictureModelId | null>(null);
  const [shape, setShape] = useState<PictureShape>(DEFAULT_PICTURE_SHAPE);
  const [change, setChange] = useState<PictureChange | null>(null);
  const [making, setMaking] = useState(false);
  const [picking, setPicking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const size = useImageSize(reference?.url);
  const hasReference = reference !== null;
  const sizeKnown = !hasReference || size !== null;
  const referenceSize = size ?? undefined;
  const priceOf = (id: PictureModelId) =>
    sizeKnown ? priceText(id, shape, referenceSize) : UNKNOWN_PRICE;
  const groups: PickerGroup[] = inGroups(PICTURE_MODELS).map((group) => ({
    ...group,
    models: group.models.map((m) => ({
      id: m.id,
      name: m.name,
      price: priceOf(m.id),
      ...(m.recommended ? { note: RECOMMENDED_LABEL } : {}),
    })),
  }));
  const block = holdBlock({ pictures, hasText: description.trim().length > 0, hasReference });

  useEffect(() => onBusyChange({ making, picking }), [making, picking, onBusyChange]);

  useEffect(() => {
    if (!hasReference) setChange(null);
  }, [hasReference]);

  const make = async () => {
    const picked = hasReference ? change : null;
    setFailed(null);
    setMaking(true);
    try {
      const made = await api.invoke("pictures:make", {
        kind,
        text: description,
        name,
        model,
        shape,
        change: picked,
        ...(reference ? { reference: reference.ref } : {}),
      });
      setChange(null);
      onMade(made, isAngle(kind, picked) ? picked : undefined);
    } catch (e) {
      const reason = errorMessage(e);
      setFailed(reason ? `Không tạo được ảnh: ${reason}` : "Không tạo được ảnh");
    } finally {
      setMaking(false);
    }
  };

  const pickReference = async () => {
    setPicking(true);
    setFailed(null);
    try {
      const [staged] = await api.invoke("assets:pick-images");
      if (staged) onOutsideReference({ ref: { source: "staged", id: staged.id }, url: staged.url });
    } catch (e) {
      setFailed(errorMessage(e));
    } finally {
      setPicking(false);
    }
  };

  const describeLabel = describe.mode
    ? DESCRIBE_LABEL[describe.mode]
    : DESCRIBE_LABEL["from-pictures"];
  const describeDisabled = describe.mode === null || describe.running || locked || making;
  const describeIcon = describe.running ? <LoaderCircle className="animate-spin" /> : <Sparkles />;
  const describeText = describe.running ? "Đang viết…" : describeLabel;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <label htmlFor="asset-description" className="font-medium">
          Mô tả
        </label>
        <span className="flex-1" />
        {describe.canUndo && !describe.running && (
          <Button variant="ghost-muted" size="xs" onClick={describe.onUndo}>
            Hoàn tác
          </Button>
        )}
        {describe.paid ? (
          <HoldButton tone="outline" size="xs" disabled={describeDisabled} onHold={describe.onRun}>
            {describeIcon}
            {describe.running ? describeText : `Giữ để ${describeLabel.toLowerCase()}`}
          </HoldButton>
        ) : (
          <Button variant="outline" size="xs" disabled={describeDisabled} onClick={describe.onRun}>
            {describeIcon}
            {describeText}
          </Button>
        )}
      </div>
      <PromptBox
        id="asset-description"
        value={description}
        onChange={onDescriptionChange}
        placeholder={copy.placeholder}
        rows={4}
        top={
          reference && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-md border py-0.5 pr-0.5 pl-0.5 text-xs">
                <img
                  src={reference.url}
                  alt=""
                  className="h-6 w-4 rounded-sm bg-muted object-cover"
                  draggable={false}
                />
                Ảnh mẫu
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label="Bỏ ảnh mẫu"
                  title="Bỏ ảnh mẫu"
                  className="size-5 [&_svg]:size-3"
                  disabled={making}
                  onClick={onClearReference}
                >
                  <X />
                </Button>
              </span>
              {changesFor(kind).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={change === option}
                  disabled={making}
                  onClick={() => setChange((current) => (current === option ? null : option))}
                  className={cn(
                    "h-6 cursor-pointer rounded-full border px-2.5 text-xs transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-64",
                    change === option &&
                      "border-foreground bg-foreground text-background hover:bg-foreground/90",
                  )}
                >
                  {changeLabel(option)}
                </button>
              ))}
            </>
          )
        }
        note={warnsOfNewSubject({ pictures, hasReference }) ? copy.newSubject : null}
        maxLength={MAX_PICTURE_PROMPT_CHARS}
        tools={
          <>
            {!hasReference && (
              <Button
                variant="outline"
                size="xs"
                disabled={locked || picking || making}
                onClick={pickReference}
              >
                {picking ? <LoaderCircle className="animate-spin" /> : <Plus />}
                Ảnh mẫu
              </Button>
            )}
            <ModelPicker
              value={model}
              onChange={(id) => setModel(id === null ? null : (id as PictureModelId))}
              auto={{
                name: pictureModel(DEFAULT_PICTURE_MODEL).name,
                price: priceOf(DEFAULT_PICTURE_MODEL),
              }}
              groups={groups}
              disabled={making}
            />
            <ShapePicker value={shape} onChange={setShape} disabled={making} />
          </>
        }
        action={
          <HoldButton
            tone="outline"
            size="sm"
            className="shrink-0"
            disabled={locked || making || block !== null || !sizeKnown}
            onHold={make}
          >
            {block === "full" ? (
              "Đã đủ 4 ảnh"
            ) : (
              <>
                Giữ để tạo ảnh
                <ButtonPrice>{priceOf(model ?? DEFAULT_PICTURE_MODEL)}</ButtonPrice>
              </>
            )}
          </HoldButton>
        }
      />
      {failed && <span className="text-xs text-destructive-foreground">{failed}</span>}
    </div>
  );
}
