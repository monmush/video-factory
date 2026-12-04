import { CUTOUT_USD } from "@shared/cost/rates";
import { formatCost } from "@shared/credits";
import { cleanHandleInput, HANDLE_PATTERN, toHandle } from "@shared/handle";
import {
  type AngleId,
  type Asset,
  type AssetKind,
  type CoreAngle,
  type ImageOrigin,
  type ImageRef,
  MAX_CHARACTER_IMAGES,
  type MadePicture,
  mediaUrl,
  type PictureMade,
  type PlaceFinding,
  type StagedImage,
} from "@shared/ipc";
import {
  describeMode,
  type ReferenceChoice,
  referenceAfterAdd,
  referenceAfterRemove,
  referenceAfterReplace,
} from "@shared/picture-composer";
import type { PictureKind } from "@shared/picture-prompt";
import {
  findingLabel,
  findingReason,
  isAccepted,
  isFlagged,
  PLACE_CHECK_RULE,
} from "@shared/place-check";
import { type VoiceTakes, voiceTakesOf } from "@shared/voice-takes";
import {
  characterVoiceTraits,
  cleanVoiceText,
  defaultVoiceText,
  takenVoiceTexts,
  voiceKey,
} from "@shared/voices";
import { ImagePlus, LoaderCircle, Sparkles, Star, TriangleAlert, Upload, X } from "lucide-react";
import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { ANGLE_LABELS, ASSET_KINDS } from "@/lib/asset-kinds";
import { errorMessage } from "@/lib/errors";
import { usePaidTextAi } from "@/lib/text-ai";
import { cn } from "@/lib/utils";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { ImageViewer, type ViewerImage } from "./image-viewer";
import { PictureComposer, type PictureReference } from "./picture-composer";
import { PictureSlots } from "./picture-slots";
import { Button } from "./ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "./ui/dialog";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Input } from "./ui/input";
import { Tabs, TabsList, TabsTab } from "./ui/tabs";
import { Textarea } from "./ui/textarea";
import { VoiceField } from "./voice-field";

interface DraftImage {
  key: string;
  ref: ImageRef;
  url: string;
  origin: ImageOrigin;
  angle?: AngleId;
  check?: PlaceFinding | null;
  original?: DraftImage;
  isCutout?: boolean;
  cutoutKept?: boolean;
  cutoutUsable?: boolean;
  made?: PictureMade;
}

const usesComposer = (kind: AssetKind): kind is PictureKind =>
  kind === "environment" || kind === "character";

const fromStaged = (
  s: StagedImage,
  origin: ImageOrigin = "upload",
  angle?: AngleId,
): DraftImage => ({
  key: s.id,
  ref: { source: "staged", id: s.id },
  url: s.url,
  origin,
  angle,
});

const fromAsset = (asset: Asset): DraftImage[] =>
  asset.images.map((img) => {
    const isCutout = Boolean(img.cutout) && img.cutout?.file === img.file;
    return {
      key: img.id,
      ref: { source: "asset", assetId: asset.id, id: img.id },
      url: mediaUrl.asset(asset.id, img.file),
      origin: img.origin ?? "upload",
      angle: img.angle,
      check: img.placeCheck,
      isCutout,
      cutoutKept: Boolean(img.cutout) && !isCutout,
      cutoutUsable: img.cutout?.usable,
      made: img.made,
      original: img.original && {
        key: img.id,
        ref: { source: "asset", assetId: asset.id, id: img.id, restore: true },
        url: mediaUrl.asset(asset.id, img.original.file),
        origin: img.original.origin ?? "upload",
        angle: img.angle,
        check: img.original.placeCheck ?? null,
        cutoutKept: isCutout,
        cutoutUsable: isCutout ? img.cutout?.usable : undefined,
      },
    };
  });

const toRef = (image: DraftImage): ImageRef => {
  if (image.ref.source === "staged")
    return { ...image.ref, origin: image.origin, angle: image.angle, made: image.made };
  return { ...image.ref, angle: image.angle };
};

export function AssetDialog({
  open,
  onOpenChange,
  kind,
  asset,
  onCreated,
  initialImages,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: AssetKind;
  asset?: Asset;
  onCreated?: (asset: Asset) => void;
  initialImages?: StagedImage[];
}) {
  const [guard, setGuard] = useState<CloseGuard>(null);
  const [closeRequests, setCloseRequests] = useState(0);
  const formKind = asset?.kind ?? kind;

  const requestClose = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (guard === "work-in-flight") return;
    if (guard === "unsaved-ai") return setCloseRequests((n) => n + 1);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={requestClose} disablePointerDismissal>
      <DialogPopup
        className={usesComposer(formKind) ? "max-w-3xl" : "max-w-5xl"}
        showCloseButton={guard !== "work-in-flight"}
      >
        {open && (
          <AssetForm
            kind={formKind}
            character={asset}
            closeRequests={closeRequests}
            onGuardChange={setGuard}
            onCreated={onCreated}
            initialImages={initialImages}
            onDone={() => {
              setGuard(null);
              onOpenChange(false);
            }}
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}

type CloseGuard = "work-in-flight" | "unsaved-ai" | null;

type CleanReview = {
  key: string;
  image: StagedImage;
  check: PlaceFinding | null;
  note: string | null;
  cutout?: { usable: boolean };
};

type Reference = ReferenceChoice<PictureReference>;

function AssetForm({
  kind,
  character,
  closeRequests,
  onGuardChange,
  onCreated,
  initialImages,
  onDone,
}: {
  kind: AssetKind;
  character?: Asset;
  onCreated?: (asset: Asset) => void;
  initialImages?: StagedImage[];
  closeRequests: number;
  onGuardChange: (guard: CloseGuard) => void;
  onDone: () => void;
}) {
  const workspace = useWorkspace();
  const copy = ASSET_KINDS[kind];
  const [images, setImages] = useState<DraftImage[]>(() =>
    character
      ? fromAsset(character)
      : (initialImages ?? []).slice(0, MAX_CHARACTER_IMAGES).map((s) => fromStaged(s)),
  );
  const latestImages = useRef(images);
  latestImages.current = images;
  const [reference, setReference] = useState<Reference>(() =>
    images[0] ? { slot: images[0].key } : null,
  );
  const [name, setName] = useState(character?.name ?? "");
  const [handle, setHandle] = useState(character?.handle ?? "");
  const [handleTouched, setHandleTouched] = useState(Boolean(character));
  const [description, setDescription] = useState(character?.description ?? "");
  const [previousDescription, setPreviousDescription] = useState<string | null>(null);
  const [tab, setTab] = useState<"pictures" | "voice">("pictures");
  const latestDescription = useRef(description);
  latestDescription.current = description;
  const [describing, setDescribing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const createdId = useRef<string | null>(null);
  const paidText = usePaidTextAi();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addNote, setAddNote] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const isPlace = kind === "environment";
  const isProduct = kind === "product";
  const placeChecksRequested = useRef(new Set<string>());
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const [cleaning, setCleaning] = useState<Set<string>>(new Set());
  const [reviews, setReviews] = useState<CleanReview[]>([]);
  const [viewer, setViewer] = useState<{ images: ViewerImage[]; index: number } | null>(null);
  const thumbs = useRef(new Map<string, HTMLImageElement>());
  const thumbRef = (id: string) => (el: HTMLImageElement | null) => {
    if (el) thumbs.current.set(id, el);
    else thumbs.current.delete(id);
  };
  const fromThumb = (id: string) => () => thumbs.current.get(id) ?? null;
  const [cleanPrice, setCleanPrice] = useState<number | null>(null);
  const [contains, setContains] = useState<string[]>(character?.contains ?? []);
  const members = contains
    .map((id) => workspace.assets.find((a) => a.id === id))
    .filter((a): a is Asset => Boolean(a));
  const memberOf = character
    ? workspace.assets.find((a) => a.contains?.includes(character.id))
    : undefined;
  const defaultVoice = defaultVoiceText(
    characterVoiceTraits(name, description),
    takenVoiceTexts(workspace.assets, character?.id),
  );
  const [typedVoice, setTypedVoice] = useState<string | null>(() =>
    character?.voice && voiceKey(character.voice) !== voiceKey(defaultVoice)
      ? character.voice
      : null,
  );
  const voice = cleanVoiceText(typedVoice ?? "") || defaultVoice;
  const savedVoiceSample = character?.voiceSample ?? null;
  const savedVoiceTakes = character?.voiceTakes ?? [];
  const [voices, setVoices] = useState<VoiceTakes>(() => voiceTakesOf(character));
  const [makingVoice, setMakingVoice] = useState(false);
  const earlierVoiceShown = useRef(false);
  const noteEarlierVoice = useCallback(() => {
    earlierVoiceShown.current = true;
  }, []);
  const [savedVoiceAsk] = useState(() =>
    character?.kind === "character" && character.voiceTakes === undefined
      ? { text: character.voice ?? "", name: character.name, description: character.description }
      : null,
  );
  const [pictureWork, setPictureWork] = useState({ making: false, picking: false });
  const unsavedVoice = voices.takes.some(
    (t) =>
      t.source === "made" &&
      t.costUsd !== undefined &&
      !savedVoiceTakes.some((s) => s.file === t.file),
  );

  const inFlight =
    describing ||
    saving ||
    cleaning.size > 0 ||
    makingVoice ||
    pictureWork.making ||
    pictureWork.picking;
  const busy = inFlight || adding || reviews.length > 0;
  const cleanBlocked = describing || saving || adding || pictureWork.making;
  const reviewFor = (key: string) => reviews.find((r) => r.key === key);
  const unsavedAi =
    unsavedVoice ||
    reviews.length > 0 ||
    images.some((i) => (i.origin === "ai" || i.isCutout) && i.ref.source === "staged");
  const anyFlagged = isPlace && images.some((i) => isFlagged(i.check));

  useEffect(() => {
    if (!isPlace) return;
    for (const key of placeChecksRequested.current) {
      if (!images.some((i) => i.key === key)) placeChecksRequested.current.delete(key);
    }
    const todo = images.filter(
      (i) => i.check === undefined && !placeChecksRequested.current.has(i.key),
    );
    if (!todo.length) return;
    for (const image of todo) placeChecksRequested.current.add(image.key);
    const keys = todo.map((i) => i.key);
    setChecking((current) => new Set([...current, ...keys]));
    api
      .invoke("assets:check-place", { images: todo.map((i) => i.ref) })
      .catch(() => todo.map(() => null))
      .then((found) =>
        setImages((current) =>
          current.map((image) => {
            const at = keys.indexOf(image.key);
            return at < 0 || image.check !== undefined
              ? image
              : { ...image, check: found[at] ?? null };
          }),
        ),
      )
      .finally(() =>
        setChecking((current) => new Set([...current].filter((key) => !keys.includes(key)))),
      );
  }, [images, isPlace]);

  useEffect(() => {
    if (!anyFlagged || cleanPrice !== null) return;
    api
      .invoke("assets:estimate-clean")
      .then((r) => setCleanPrice(r.cost))
      .catch(() => undefined);
  }, [anyFlagged, cleanPrice]);

  const commitImages = (next: DraftImage[]) => {
    latestImages.current = next;
    setImages(next);
  };

  const freeSlots = Math.max(
    0,
    MAX_CHARACTER_IMAGES - images.length - (pictureWork.making ? 1 : 0),
  );

  const addImages = (added: DraftImage[], made: boolean): number => {
    const before = latestImages.current;
    const room = MAX_CHARACTER_IMAGES - before.length - (pictureWork.making && !made ? 1 : 0);
    const accepted = added.slice(0, Math.max(0, room));
    const first = accepted[0];
    if (!first) return 0;
    commitImages([...before, ...accepted]);
    setReference((current) =>
      referenceAfterAdd(
        current,
        before.map((i) => i.key),
        first.key,
        made,
      ),
    );
    return accepted.length;
  };

  const discardCleaned = (key: string) =>
    setReviews((current) => current.filter((r) => r.key !== key));

  const removeImage = (key: string) => {
    discardCleaned(key);
    const next = latestImages.current.filter((i) => i.key !== key);
    commitImages(next);
    setReference((current) =>
      referenceAfterRemove(
        current,
        next.map((i) => i.key),
        key,
      ),
    );
  };

  const replaceWith = async (
    key: string,
    make: (target: DraftImage) => Promise<Omit<CleanReview, "key">> | null,
    failure: string,
  ) => {
    const target = images.find((i) => i.key === key);
    const task = target && !cleaning.has(key) ? make(target) : null;
    if (!task) return;
    setCleaning((current) => new Set(current).add(key));
    setError(null);
    try {
      const review = await task;
      setReviews((current) => [...current.filter((r) => r.key !== key), { key, ...review }]);
    } catch (e) {
      setError(`${failure}: ${errorMessage(e)}`);
    } finally {
      setCleaning((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  const spentNote = (source: string, cost: number | null) =>
    source === "fixture"
      ? "Chế độ thử: ảnh mẫu, chưa gọi API."
      : source === "kept"
        ? "Đã có từ trước, không tốn thêm."
        : cost !== null
          ? `Đã dùng khoảng ${formatCost(cost)}.`
          : null;

  const clean = (key: string) =>
    replaceWith(
      key,
      (target) =>
        isFlagged(target.check)
          ? api
              .invoke("assets:clean-place-photo", { image: target.ref, finding: target.check })
              .then((r) => ({
                image: r.image,
                check: r.finding,
                note: spentNote(r.source, r.cost),
              }))
          : null,
      "Không làm sạch được ảnh",
    );

  const decidable = (image: DraftImage) => image.ref.source === "asset" && !image.ref.restore;

  const acceptFinding = async (image: DraftImage, accepted: boolean) => {
    if (image.ref.source !== "asset" || !image.check) return;
    setError(null);
    try {
      await api.invoke("assets:accept-place-finding", {
        assetId: image.ref.assetId,
        imageIds: [image.ref.id],
        accepted,
      });
      const checkAgain = !accepted && image.check.rule !== PLACE_CHECK_RULE;
      if (checkAgain) placeChecksRequested.current.delete(image.key);
      setImages((current) =>
        current.map((i) => {
          if (i.key !== image.key || !i.check) return i;
          return { ...i, check: checkAgain ? undefined : { ...i.check, accepted } };
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const cutOut = (key: string) =>
    replaceWith(
      key,
      (target) =>
        target.isCutout
          ? null
          : api.invoke("assets:cut-out-product-photo", { image: target.ref }).then((r) => ({
              image: r.image,
              check: null,
              note: spentNote(r.source, r.cost),
              cutout: { usable: r.usable },
            })),
      "Không tách được nền",
    );

  const acceptCleaned = (review: CleanReview) => {
    setImages((current) =>
      current.map((image): DraftImage => {
        if (image.key !== review.key) return image;
        const base = { key: review.image.id, url: review.image.url, angle: image.angle };
        return review.cutout
          ? {
              ...base,
              ref: {
                source: "staged",
                id: review.image.id,
                cleanOf: toRef(image),
                cutout: true,
              },
              origin: image.origin,
              isCutout: true,
              cutoutUsable: review.cutout.usable,
              original: { ...image, cutoutKept: false },
            }
          : {
              ...base,
              ref: { source: "staged", id: review.image.id, cleanOf: toRef(image) },
              origin: "ai",
              check: review.check ?? null,
              original: image,
            };
      }),
    );
    setReference((current) => referenceAfterReplace(current, review.key, review.image.id));
    setReviews((current) => current.filter((r) => r.key !== review.key));
  };

  const restoreOriginal = (key: string) => {
    const original = images.find((i) => i.key === key)?.original;
    if (!original) return;
    setImages((current) => current.map((image) => (image.key === key ? original : image)));
    setReference((current) => referenceAfterReplace(current, key, original.key));
  };

  const reviewed = reviews.flatMap((review) => {
    const original = images.find((i) => i.key === review.key);
    return original ? [{ review, original }] : [];
  });

  useEffect(() => {
    onGuardChange(inFlight ? "work-in-flight" : unsavedAi ? "unsaved-ai" : null);
  }, [inFlight, unsavedAi, onGuardChange]);

  useEffect(() => {
    if (closeRequests > 0) setConfirmDiscard(true);
  }, [closeRequests]);

  const cancel = () => {
    if (unsavedAi && !confirmDiscard) setConfirmDiscard(true);
    else onDone();
  };

  const setAngle = (key: string, angle: AngleId | undefined) =>
    setImages((current) => current.map((i) => (i.key === key ? { ...i, angle } : i)));

  useEffect(() => {
    if (!handleTouched) setHandle(toHandle(name));
  }, [name, handleTouched]);

  const handleTaken = workspace.assets.some((a) => a.handle === handle && a.id !== character?.id);
  const handleError = !handle
    ? null
    : !HANDLE_PATTERN.test(handle)
      ? "Chỉ dùng chữ thường không dấu, số và dấu gạch ngang."
      : handleTaken
        ? `@${handle} đã được dùng trong thư viện.`
        : null;
  const canSave = name.trim().length > 0 && handle.length > 0 && !handleError && !busy;

  const canAdd = !adding && !saving && freeSlots > 0;

  const addStaged = (staged: StagedImage[], offered: number) => {
    const accepted = addImages(
      staged.map((s) => fromStaged(s)),
      false,
    );
    const notes = [
      offered > staged.length
        ? `Bỏ qua ${offered - staged.length} tệp không phải ảnh PNG, JPG, WebP hoặc quá 25 MB.`
        : null,
      accepted < staged.length
        ? `Mỗi ${copy.noun} tối đa ${MAX_CHARACTER_IMAGES} ảnh; đã bỏ bớt ảnh thừa.`
        : null,
    ].filter(Boolean);
    setAddNote(notes.length ? notes.join(" ") : null);
  };

  const withAdding = async (task: () => Promise<void>) => {
    setAdding(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(`Không thêm được ảnh: ${errorMessage(e)}`);
    } finally {
      setAdding(false);
    }
  };

  const pickImages = () =>
    withAdding(async () => {
      const staged = await api.invoke("assets:pick-images");
      addStaged(staged, staged.length);
    });

  const dropFiles = (files: File[]) => {
    if (!canAdd) return;
    const paths = api.pathsForFiles(files);
    if (paths.length === 0) return;
    void withAdding(async () =>
      addStaged(await api.invoke("assets:stage-paths", paths), paths.length),
    );
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    dropFiles([...event.dataTransfer.files]);
  };

  const makeCover = (key: string) =>
    setImages((current) => {
      const picked = current.find((i) => i.key === key);
      return picked ? [picked, ...current.filter((i) => i.key !== key)] : current;
    });

  const addMadePicture = (made: MadePicture, angle: CoreAngle | undefined) =>
    addImages([{ ...fromStaged(made.image, "ai", angle), made: made.made }], true);

  const describe = async () => {
    const before = description;
    const withText = usesComposer(kind) && before.trim().length > 0;
    setDescribing(true);
    setError(null);
    try {
      const result = await api.invoke("assets:describe", {
        kind,
        name,
        images: images.map((i) => i.ref),
        ...(withText ? { text: before } : {}),
      });
      setPreviousDescription(latestDescription.current);
      setDescription(result.description);
    } catch (e) {
      setError(`Không viết được mô tả: ${errorMessage(e)}`);
    } finally {
      setDescribing(false);
    }
  };

  const undoDescription = () => {
    if (previousDescription === null) return;
    setDescription(previousDescription);
    setPreviousDescription(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const input = {
      kind,
      name,
      handle,
      description,
      images: images.map(toRef),
      contains: kind === "product" ? contains : undefined,
      voice: kind === "character" ? voice : undefined,
      voiceSample:
        kind === "character" && voices.inUse !== savedVoiceSample ? voices.inUse : undefined,
      voiceTakes:
        kind === "character" &&
        (JSON.stringify(voices.takes) !== JSON.stringify(savedVoiceTakes) ||
          (earlierVoiceShown.current && character?.voiceTakes === undefined))
          ? voices.takes
          : undefined,
    };
    try {
      const id = character?.id ?? createdId.current;
      if (id) await api.invoke("assets:update", id, input);
      else {
        const created = await api.invoke("assets:create", input);
        createdId.current = created.id;
        onCreated?.(created);
      }
      await refreshWorkspace();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!character) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    try {
      await api.invoke("assets:delete", character.id);
      await refreshWorkspace();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setConfirmDelete(false);
    }
  };

  const viewImages = (index: number, key: (image: DraftImage) => string) =>
    setViewer({
      images: images.map((i, n) => ({
        url: i.url,
        label: n === 0 ? "Ảnh chính" : undefined,
        origin: fromThumb(key(i)),
        transparent: i.isCutout,
      })),
      index,
    });

  const nameField = (
    <Field label="Tên" htmlFor="character-name">
      <Input
        id="character-name"
        value={name}
        onValueChange={setName}
        placeholder={copy.namePlaceholder}
        autoFocus
      />
    </Field>
  );

  const handleField = (
    <Field
      label="Mã gắn thẻ"
      htmlFor="character-handle"
      hint={handleError ?? undefined}
      invalid={Boolean(handleError)}
    >
      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-muted-foreground">
          @
        </span>
        <Input
          id="character-handle"
          className="[&_input]:pl-7 [&_input]:font-mono"
          value={handle}
          aria-invalid={Boolean(handleError)}
          onValueChange={(value) => {
            setHandleTouched(true);
            setHandle(cleanHandleInput(value));
          }}
          onBlur={() => setHandle((h) => h.replace(/-+$/, ""))}
        />
      </div>
    </Field>
  );

  const reviewList = reviewed.map(({ review, original }) => (
    <ReviewCard
      key={review.key}
      review={review}
      original={original}
      thumbRef={thumbRef}
      onView={(list, index) =>
        setViewer({
          images: list.map((image) => ({ ...image, origin: fromThumb(`review:${image.url}`) })),
          index,
        })
      }
      onDiscard={() => discardCleaned(review.key)}
      onAccept={() => acceptCleaned(review)}
    />
  ));

  const restoreButton = (image: DraftImage) =>
    image.original &&
    !reviewFor(image.key) && (
      <Button
        size="xs"
        variant="ghost-muted"
        className="self-start"
        disabled={busy}
        onClick={() => restoreOriginal(image.key)}
      >
        Dùng ảnh gốc
      </Button>
    );

  const placeCheckControls = (image: DraftImage) => (
    <>
      {isFlagged(image.check) && (
        <>
          <p className="text-xs text-warning-foreground">
            {findingLabel(image.check)}
            <span className="block text-muted-foreground">{findingReason(image.check)}</span>
          </p>
          {!reviewFor(image.key) && (
            <div className="flex flex-wrap items-center gap-1">
              <HoldButton
                size="xs"
                tone="outline"
                disabled={cleanBlocked || cleaning.has(image.key)}
                onHold={() => clean(image.key)}
              >
                Giữ để làm sạch
                {cleanPrice !== null && <ButtonPrice>~{formatCost(cleanPrice)}</ButtonPrice>}
              </HoldButton>
              {decidable(image) && (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={cleaning.has(image.key)}
                  onClick={() => acceptFinding(image, true)}
                >
                  Giữ nguyên
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {isAccepted(image.check) && decidable(image) && (
        <div className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
          <span title={findingLabel(image.check) ?? undefined}>Đã giữ nguyên</span>
          <Button size="xs" variant="ghost-muted" onClick={() => acceptFinding(image, false)}>
            Hoàn tác
          </Button>
        </div>
      )}
    </>
  );

  const angleSelect = (image: DraftImage) => (
    <select
      aria-label="Góc chụp"
      value={image.angle ?? ""}
      onChange={(e) => setAngle(image.key, (e.target.value || undefined) as AngleId | undefined)}
      className={cn(
        "w-full cursor-pointer rounded-md bg-transparent px-1 py-0.5 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        image.angle ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <option value="">Chưa gắn góc</option>
      {copy.views.map((a) => (
        <option key={a} value={a}>
          {ANGLE_LABELS[a]}
        </option>
      ))}
    </select>
  );

  const slotReference =
    reference && "slot" in reference ? images.find((i) => i.key === reference.slot) : undefined;
  const pictureReference: PictureReference | null =
    reference && "outside" in reference
      ? reference.outside
      : slotReference
        ? { ref: slotReference.ref, url: slotReference.url }
        : null;

  const picturesPane = usesComposer(kind) && (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-baseline gap-2">
          <span className="font-medium">Ảnh</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {images.length}/{MAX_CHARACTER_IMAGES}
          </span>
        </div>
        <PictureSlots
          pictures={images}
          referenceKey={slotReference?.key ?? null}
          pending={pictureWork.making}
          canAdd={canAdd}
          adding={adding}
          locked={saving}
          onAdd={pickImages}
          onDropFiles={dropFiles}
          onView={(index) => viewImages(index, (i) => `slot:${i.key}`)}
          onRemove={removeImage}
          onMakeMain={makeCover}
          onUseAsReference={(key) => setReference({ slot: key })}
          thumbRef={(key) => thumbRef(`slot:${key}`)}
          busy={(image) => cleaning.has(image.key)}
          badge={(image) =>
            checking.has(image.key) ? (
              <span className="grid size-5 place-items-center rounded-md bg-black/55 text-white">
                <LoaderCircle className="size-3 animate-spin" />
              </span>
            ) : (
              isFlagged(image.check) && (
                <span
                  className="grid size-5 place-items-center rounded-md bg-warning-surface text-warning-foreground"
                  title={findingLabel(image.check) ?? undefined}
                >
                  <TriangleAlert className="size-3" />
                </span>
              )
            )
          }
          below={(image) => (
            <>
              {kind === "character" && angleSelect(image)}
              {isPlace && placeCheckControls(image)}
              {restoreButton(image)}
            </>
          )}
        />
        {reviewList.length > 0 && <div className="flex flex-col gap-3 pt-2">{reviewList}</div>}
        {addNote && <p className="text-xs text-muted-foreground">{addNote}</p>}
      </div>
      <PictureComposer
        kind={kind}
        name={name}
        description={description}
        onDescriptionChange={(text) => {
          setDescription(text);
          setPreviousDescription(null);
        }}
        pictures={images.length}
        reference={pictureReference}
        onOutsideReference={(outside) => setReference({ outside })}
        onClearReference={() => setReference(null)}
        locked={saving || cleaning.size > 0 || adding}
        onMade={addMadePicture}
        onBusyChange={setPictureWork}
        describe={{
          mode: describeMode(description.trim().length > 0, images.length),
          running: describing,
          paid: paidText,
          canUndo: previousDescription !== null,
          onRun: describe,
          onUndo: undoDescription,
        }}
      />
    </div>
  );

  const composerBody = (
    <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-5">
      <div className="grid grid-cols-2 gap-3">
        {nameField}
        {handleField}
      </div>
      {kind === "character" ? (
        <div className="grid">
          <div
            role="tabpanel"
            aria-label="Hình ảnh"
            inert={tab !== "pictures"}
            className={cn("col-start-1 row-start-1 min-w-0", tab !== "pictures" && "invisible")}
          >
            {picturesPane}
          </div>
          <div
            role="tabpanel"
            aria-label="Giọng nói"
            inert={tab !== "voice"}
            className={cn("col-start-1 row-start-1 min-w-0", tab !== "voice" && "invisible")}
          >
            <VoiceField
              value={voice}
              shown={typedVoice ?? defaultVoice}
              fallback={defaultVoice}
              name={name}
              description={description}
              disabled={saving}
              onChange={setTypedVoice}
              voices={voices}
              onVoicesChange={setVoices}
              saved={savedVoiceAsk}
              onEarlierVoice={noteEarlierVoice}
              onMakingChange={setMakingVoice}
            />
          </div>
        </div>
      ) : (
        picturesPane
      )}
    </div>
  );

  const productBody = (
    <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_440px] overflow-y-auto">
      <section
        aria-label="Ảnh tham chiếu"
        className={cn(
          "m-3 mr-0 flex min-h-[440px] flex-col rounded-xl border border-dashed bg-muted/50 transition-colors",
          dragging && "border-ring bg-accent",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          if (canAdd) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {images.length === 0 ? (
          <div className="m-auto flex max-w-xs flex-col items-center gap-3 p-6 text-center">
            <div className="grid size-11 place-items-center rounded-xl bg-background text-muted-foreground shadow-xs">
              <ImagePlus className="size-5" />
            </div>
            <div className="font-medium">Thêm ảnh tham chiếu</div>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.emptyImagesHint}</p>
            <Button variant="outline" disabled={!canAdd} onClick={pickImages}>
              {adding ? <LoaderCircle className="animate-spin" /> : <Upload />}
              {adding ? "Đang thêm ảnh…" : "Tải ảnh lên"}
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 p-3">
              {images.map((image, index) => (
                <div key={image.key} className="flex flex-col gap-1.5">
                  <figure
                    className={cn(
                      "group relative aspect-[3/4] overflow-hidden rounded-lg",
                      image.isCutout ? "bg-checker" : "bg-background",
                    )}
                  >
                    <button
                      type="button"
                      aria-label="Xem ảnh lớn"
                      className="size-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      onClick={() => viewImages(index, (i) => `grid:${i.url}`)}
                    >
                      <img
                        ref={thumbRef(`grid:${image.url}`)}
                        src={image.url}
                        alt=""
                        className="size-full object-contain"
                        draggable={false}
                      />
                    </button>
                    {cleaning.has(image.key) && (
                      <span className="absolute inset-0 grid place-items-center bg-background/60">
                        <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
                      </span>
                    )}
                    {index === 0 ? (
                      <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white">
                        Ảnh chính
                      </span>
                    ) : (
                      <Button
                        size="xs"
                        variant="secondary"
                        className="absolute bottom-2 left-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                        onClick={() => makeCover(image.key)}
                      >
                        <Star />
                        Đặt làm ảnh chính
                      </Button>
                    )}
                    <span className="absolute top-2 right-2 flex gap-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                      <Button
                        size="icon-xs"
                        variant="secondary"
                        aria-label="Bỏ ảnh"
                        title="Bỏ ảnh"
                        disabled={cleaning.has(image.key)}
                        onClick={() => removeImage(image.key)}
                      >
                        <X />
                      </Button>
                    </span>
                  </figure>
                  {isProduct && image.cutoutUsable === false && (
                    <p className="text-xs text-warning-foreground">
                      Chạm mép ảnh, video không dùng được
                    </p>
                  )}
                  {isProduct &&
                    !image.isCutout &&
                    !reviewFor(image.key) &&
                    (image.cutoutKept ? (
                      <Button
                        size="xs"
                        variant="outline"
                        className="self-start"
                        disabled={cleanBlocked || cleaning.has(image.key)}
                        onClick={() => cutOut(image.key)}
                      >
                        Tách nền
                      </Button>
                    ) : (
                      <HoldButton
                        size="xs"
                        tone="outline"
                        className="self-start"
                        disabled={cleanBlocked || cleaning.has(image.key)}
                        onHold={() => cutOut(image.key)}
                      >
                        Giữ để tách nền
                        <ButtonPrice>~{formatCost(CUTOUT_USD)}</ButtonPrice>
                      </HoldButton>
                    ))}
                  {restoreButton(image)}
                </div>
              ))}
              {freeSlots > 0 && (
                <button
                  type="button"
                  disabled={!canAdd}
                  onClick={pickImages}
                  className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-muted-foreground hover:bg-background hover:text-foreground disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  {adding ? (
                    <LoaderCircle className="size-5 animate-spin" />
                  ) : (
                    <ImagePlus className="size-5" />
                  )}
                  <span className="text-xs">{adding ? "Đang thêm…" : "Thêm ảnh"}</span>
                  <span className="text-2xs">
                    {images.length}/{MAX_CHARACTER_IMAGES}
                  </span>
                </button>
              )}
            </div>

            {reviewList.length > 0 && (
              <div className="mx-3 mb-3 flex flex-col gap-3">{reviewList}</div>
            )}

            {addNote && <p className="mt-auto p-3 pt-0 text-xs text-muted-foreground">{addNote}</p>}
          </>
        )}
      </section>

      <div className="flex flex-col gap-5 p-5">
        {nameField}
        {handleField}

        <Field label="Mô tả" htmlFor="character-description">
          <Textarea
            id="character-description"
            rows={6}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={copy.descriptionPlaceholder}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {paidText ? (
              <HoldButton
                tone="outline"
                size="sm"
                disabled={images.length === 0 || describing || adding || saving}
                onHold={describe}
              >
                {describing ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                {describing ? "Đang mô tả…" : "Giữ để tạo mô tả từ ảnh"}
              </HoldButton>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={images.length === 0 || describing || adding || saving}
                title={
                  images.length === 0
                    ? "Thêm ảnh để tạo mô tả"
                    : adding
                      ? "Đợi thêm ảnh xong"
                      : undefined
                }
                onClick={describe}
              >
                {describing ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                {describing ? "Đang mô tả…" : "Tạo mô tả từ ảnh"}
              </Button>
            )}
            {previousDescription !== null && !describing && (
              <Button variant="ghost-muted" size="sm" onClick={undoDescription}>
                Hoàn tác
              </Button>
            )}
          </div>
        </Field>

        {(members.length > 0 || memberOf) && (
          <div className="flex flex-col gap-1.5">
            <span className="font-medium">Bộ sản phẩm</span>
            {memberOf && (
              <p className="text-xs text-muted-foreground">Nằm trong bộ: {memberOf.name}</p>
            )}
            {members.length > 0 && (
              <ul className="flex flex-col gap-1">
                {members.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <span className="font-mono text-muted-foreground">@{m.handle}</span>
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={`Bỏ ${m.name} khỏi bộ`}
                      title="Bỏ khỏi bộ"
                      disabled={busy}
                      onClick={() => setContains((c) => c.filter((id) => id !== m.id))}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const title = character ? copy.titleEdit : copy.titleNew;

  const footer =
    confirmDiscard && unsavedAi && !inFlight ? (
      <DialogFooter className="bg-warning-surface">
        <span className="flex-1 text-warning-foreground">
          Ảnh hoặc giọng AI vừa tạo chưa được lưu. Đóng sẽ bỏ.
        </span>
        <Button variant="outline" onClick={() => setConfirmDiscard(false)}>
          Ở lại
        </Button>
        <Button variant="ghost-muted" onClick={onDone}>
          Bỏ và đóng
        </Button>
      </DialogFooter>
    ) : (
      <DialogFooter>
        {character && (
          <Button
            variant="ghost-muted"
            disabled={busy}
            className={cn(confirmDelete && "text-destructive-foreground")}
            onClick={remove}
            onBlur={() => setConfirmDelete(false)}
          >
            {confirmDelete ? "Bấm lần nữa để xóa" : copy.remove}
          </Button>
        )}
        <span className="flex-1" />
        {inFlight && !saving && (
          <span className="text-xs text-muted-foreground">
            {cleaning.size > 0 || pictureWork.making
              ? "Đang tạo ảnh…"
              : makingVoice
                ? "Đang tạo giọng…"
                : describing
                  ? "Đang viết mô tả…"
                  : null}
          </span>
        )}
        <Button
          variant="outline"
          disabled={inFlight}
          title={inFlight ? "Đợi xong rồi đóng, để không mất kết quả" : undefined}
          onClick={cancel}
        >
          Hủy
        </Button>
        <Button disabled={!canSave} onClick={save}>
          {character ? "Lưu thay đổi" : copy.create}
        </Button>
      </DialogFooter>
    );

  const rest = (
    <>
      {error && (
        <p className="border-t bg-destructive-surface px-5 py-2 text-xs text-destructive-foreground">
          {error}
        </p>
      )}
      {footer}
      <ImageViewer
        images={viewer?.images ?? []}
        index={viewer?.index ?? null}
        onIndexChange={(index) => setViewer((v) => v && { ...v, index })}
        onClose={() => setViewer(null)}
      />
    </>
  );

  if (kind === "character") {
    return (
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value === "voice" ? "voice" : "pictures")}
        className="contents"
      >
        <DialogHeader className="flex-row items-center gap-3 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <TabsList className="ml-auto">
            <TabsTab value="pictures" disabled={makingVoice}>
              Hình ảnh
            </TabsTab>
            <TabsTab value="voice" disabled={pictureWork.making}>
              Giọng nói
            </TabsTab>
          </TabsList>
        </DialogHeader>
        {composerBody}
        {rest}
      </Tabs>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      {usesComposer(kind) ? composerBody : productBody}
      {rest}
    </>
  );
}

function ReviewCard({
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
    {
      url: review.image.url,
      label: review.cutout ? "Ảnh đã tách nền" : "Ảnh đã làm sạch",
      transparent: Boolean(review.cutout),
    },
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
              className={cn(
                "aspect-[4/3] w-full rounded-md object-contain",
                n === 1 && review.cutout ? "bg-checker" : "bg-muted",
              )}
              draggable={false}
            />
            {n === 1 && !review.cutout && (
              <span className="absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs font-medium text-white">
                AI
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-col text-xs">
          {review.cutout && !review.cutout.usable && (
            <span className="text-warning-foreground">Chạm mép ảnh, video không dùng được</span>
          )}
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

function Field({
  label,
  htmlFor,
  hint,
  invalid,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p
          className={cn(
            "text-xs",
            invalid ? "text-destructive-foreground" : "text-muted-foreground",
          )}
        >
          {hint}
        </p>
      )}
    </div>
  );
}
