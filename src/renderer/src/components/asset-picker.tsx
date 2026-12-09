import { type Asset, type AssetKind, mediaUrl, type Series } from "@shared/ipc";
import { Check, ImagePlus, Plus, X } from "lucide-react";
import { useState } from "react";
import { ASSET_KINDS } from "@/lib/asset-kinds";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { AssetDialog } from "./asset-dialog";
import { ProductImportDialog } from "./product-import-dialog";
import { Button } from "./ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "./ui/dialog";

const LABEL: Record<AssetKind, { title: string }> = {
  character: { title: "Nhân vật" },
  product: { title: "Sản phẩm" },
  environment: { title: "Bối cảnh" },
};

const THUMB_SHAPE: Record<AssetKind, Record<"sm" | "md", string>> = {
  character: {
    sm: "size-5.5 rounded-full [&_img]:object-[0%_18%]",
    md: "size-7 rounded-full [&_img]:object-[0%_18%]",
  },
  product: { sm: "size-5.5 rounded-[5px]", md: "size-7 rounded-md" },
  environment: { sm: "h-5.5 w-8 rounded-[5px]", md: "h-7 w-10.5 rounded-md" },
};
export const thumbShape = (kind: AssetKind, size: "sm" | "md") => THUMB_SHAPE[kind][size];

export type SeriesAssetIds = Pick<Series, "characterIds" | "productIds" | "environmentIds">;
const SERIES_KINDS = [
  ["character", "characterIds"],
  ["product", "productIds"],
  ["environment", "environmentIds"],
] as const;

export function SeriesAssetFields({
  value,
  onChange,
}: {
  value: SeriesAssetIds;
  onChange: (value: SeriesAssetIds) => void;
}) {
  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2">
      {SERIES_KINDS.map(([kind, field]) => (
        <div key={kind} className="contents">
          <span className="flex h-7 items-center text-xs text-muted-foreground">
            {LABEL[kind].title}
          </span>
          <div className="flex flex-wrap items-start gap-2">
            <AssetChips
              kind={kind}
              ids={value[field]}
              onChange={(ids) => onChange({ ...value, [field]: ids })}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AssetThumb({ asset, className }: { asset: Asset; className?: string }) {
  const cover = asset.images[0];
  const Icon = ASSET_KINDS[asset.kind].icon;
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground",
        className,
      )}
    >
      {cover ? (
        <img
          src={mediaUrl.asset(asset.id, cover.file)}
          alt=""
          draggable={false}
          className={cn("size-full object-cover", asset.kind === "character" && "object-left")}
        />
      ) : (
        <Icon className="size-1/2" />
      )}
    </span>
  );
}

export function AssetChips({
  kind,
  ids,
  onChange,
}: {
  kind: AssetKind;
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  const assets = useWorkspace().assets;
  const selected = ids.flatMap((id) => assets.find((a) => a.id === id) ?? []);
  const addLabel = `Chọn ${LABEL[kind].title.toLowerCase()}`;

  return (
    <>
      {selected.map((asset) => (
        <span key={asset.id} className="group/tile relative flex flex-col gap-1">
          {asset.images[0] ? (
            <img
              src={mediaUrl.asset(asset.id, asset.images[0].file)}
              alt=""
              draggable={false}
              className={cn(
                "h-28 rounded-lg border bg-muted object-cover",
                kind === "character" ? "w-16 object-left" : "w-auto max-w-48 min-w-14",
              )}
            />
          ) : (
            <AssetThumb asset={asset} className="h-28 w-20 rounded-lg" />
          )}
          <span className="w-0 min-w-full truncate text-xs" title={asset.name}>
            {asset.name}
          </span>
          <button
            type="button"
            className="absolute top-1 right-1 grid size-5 cursor-pointer place-items-center rounded-full bg-background/90 text-muted-foreground opacity-0 shadow-sm outline-none group-hover/tile:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Bỏ ${asset.name}`}
            onClick={() => onChange(ids.filter((id) => id !== asset.id))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {selected.length > 0 ? (
        <button
          type="button"
          className="grid h-28 w-10 cursor-pointer place-items-center self-start rounded-lg border border-dashed text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={addLabel}
          title="Chọn từ thư viện"
          onClick={() => setPicking(true)}
        >
          <Plus className="size-4" />
        </button>
      ) : (
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={addLabel}
          title="Chọn từ thư viện"
          onClick={() => setPicking(true)}
        >
          <Plus />
        </Button>
      )}
      <AssetPicker
        kind={kind}
        open={picking}
        onOpenChange={setPicking}
        selected={ids}
        onConfirm={onChange}
      />
    </>
  );
}

export function AssetPicker({
  kind,
  open,
  onOpenChange,
  selected,
  onConfirm,
}: {
  kind: AssetKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: string[];
  onConfirm: (ids: string[]) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl">
        <PickerBody
          kind={kind}
          selected={selected}
          onConfirm={(ids) => {
            onConfirm(ids);
            onOpenChange(false);
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

function PickerBody({
  kind,
  selected,
  onConfirm,
}: {
  kind: AssetKind;
  selected: string[];
  onConfirm: (ids: string[]) => void;
}) {
  const assets = useWorkspace().assets.filter((a) => a.kind === kind);
  const [draft, setDraft] = useState(selected);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [importing, setImporting] = useState(false);
  const { title } = LABEL[kind];
  const copy = ASSET_KINDS[kind];
  const select = (created: Asset[]) =>
    setDraft((ids) => [...ids, ...created.map((a) => a.id).filter((id) => !ids.includes(id))]);
  const createButtons = (
    <>
      {kind === "product" && (
        <Button variant="outline" onClick={() => setImporting(true)}>
          <ImagePlus />
          Nhập nhiều ảnh
        </Button>
      )}
      <Button variant="outline" onClick={() => setCreating(true)}>
        <Plus />
        {copy.create}
      </Button>
    </>
  );
  const allOn = assets.every((a) => draft.includes(a.id));
  const toggleAll = () =>
    setDraft((ids) =>
      allOn
        ? ids.filter((id) => !assets.some((a) => a.id === id))
        : [...ids, ...assets.map((a) => a.id).filter((id) => !ids.includes(id))],
    );
  const toggle = (id: string) =>
    setDraft((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  return (
    <>
      <DialogHeader>
        <DialogTitle>Chọn {title.toLowerCase()}</DialogTitle>
      </DialogHeader>
      {assets.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
          <p className="text-muted-foreground">Thư viện chưa có {title.toLowerCase()}.</p>
          <div className="flex gap-2">{createButtons}</div>
        </div>
      ) : (
        <div className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-4 overflow-y-auto p-5">
          {assets.map((asset) => {
            const on = draft.includes(asset.id);
            return (
              <div key={asset.id} className="relative">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(asset.id)}
                  className="group w-full cursor-pointer text-left outline-none"
                >
                  <div
                    className={cn(
                      "relative aspect-[3/4] overflow-hidden rounded-xl border bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring",
                      on && "ring-2 ring-foreground",
                    )}
                  >
                    <AssetThumb asset={asset} className="size-full rounded-none border-0" />
                    {on && (
                      <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background">
                        <Check className="size-3" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 truncate text-xs font-medium">{asset.name}</div>
                </button>
                {asset.images.length === 0 && (
                  <Button
                    size="xs"
                    variant="secondary"
                    className="absolute inset-x-2 bottom-8"
                    onClick={() => setEditing(asset)}
                  >
                    <ImagePlus />
                    Thêm ảnh
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <DialogFooter>
        {assets.length > 0 && createButtons}
        <span className="flex min-w-0 flex-1 items-center justify-end gap-2 text-xs text-muted-foreground">
          {assets.length > 1 && (
            <Button variant="ghost-muted" size="xs" onClick={toggleAll}>
              {allOn ? "Bỏ chọn" : "Chọn tất cả"}
            </Button>
          )}
          {draft.length > 0 && <span className="whitespace-nowrap">Đã chọn {draft.length}</span>}
        </span>
        <Button onClick={() => onConfirm(draft)}>Xong</Button>
      </DialogFooter>
      <AssetDialog
        kind={kind}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(asset) => select([asset])}
      />
      <AssetDialog
        kind={kind}
        asset={editing ?? undefined}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
      {kind === "product" && (
        <ProductImportDialog open={importing} onOpenChange={setImporting} onCreated={select} />
      )}
    </>
  );
}
