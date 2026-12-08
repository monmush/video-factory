import {
  availableFormat,
  castNote,
  FORMATS,
  type FormatKind,
  formatStarters,
  guidanceForChosenFormat,
  startersForChosenFormat,
} from "@shared/formats";
import type { StagedImage } from "@shared/ipc";
import type { SeriesModels } from "@shared/models";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AssetDialog } from "@/components/asset-dialog";
import { SeriesAssetFields } from "@/components/asset-picker";
import { Composer } from "@/components/composer";
import { FormatCard, FreeFormatRow } from "@/components/format-card";
import { SeriesOutputFields } from "@/components/video-model-menu";
import { api } from "@/lib/api";
import { useDraft } from "@/lib/drafts";
import { errorMessage } from "@/lib/errors";
import { refreshWorkspace } from "@/lib/workspace";

const PLACEHOLDER = "Mô tả series: nhân vật, bối cảnh, giọng điệu, cách nhắc đến sản phẩm…";

export function HomePage() {
  const navigate = useNavigate();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [format, setFormat, clearFormat] = useDraft<FormatKind | null>("series-new:format", null);
  const [name, setName, clearName] = useDraft("series-new:name", "");
  const [guidance, setGuidance, clearGuidance] = useDraft("series-new:guidance", "");
  const [characterIds, setCharacterIds, clearCharacters] = useDraft<string[]>(
    "series-new:characters",
    [],
  );
  const [productIds, setProductIds, clearProducts] = useDraft<string[]>("series-new:products", []);
  const [environmentIds, setEnvironmentIds, clearEnvironments] = useDraft<string[]>(
    "series-new:environments",
    [],
  );
  const [models, setModels, clearModels] = useDraft<SeriesModels>("series-new:models", {});
  const [dropped, setDropped] = useState<StagedImage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = availableFormat(format);
  const note = castNote(format, characterIds.length);

  const dropImages = async (files: File[]) => {
    setError(null);
    try {
      const staged = await api.invoke("assets:stage-paths", api.pathsForFiles(files));
      if (staged.length === 0) setError("Chỉ nhận ảnh PNG, JPG hoặc WebP, tối đa 25 MB.");
      else setDropped(staged);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const fillStarters = async (next: FormatKind | null, previous: FormatKind | null) => {
    try {
      const present = next ? await api.invoke("starters:add", { force: false }) : [];
      if (next) await refreshWorkspace();
      const was = formatStarters(previous);
      const will = formatStarters(next);
      const kept = (ids: readonly string[]) => ids.filter((id) => present.includes(id));
      setCharacterIds((selected) =>
        startersForChosenFormat(selected, was.characterIds, kept(will.characterIds)),
      );
      setEnvironmentIds((selected) =>
        startersForChosenFormat(selected, was.environmentIds, kept(will.environmentIds)),
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const fillSample = (next: FormatKind | null) => {
    const filled = guidanceForChosenFormat(guidance, format, next);
    if (filled === guidance) return;
    flushSync(() => setGuidance(filled));
    if (filled) textareaRef.current?.select();
  };

  const chooseFormat = (kind: FormatKind | null) => {
    const next = format === kind ? null : kind;
    if (next === format) return;
    setFormat(next);
    if (next) textareaRef.current?.focus();
    fillSample(next);
    void fillStarters(next, format);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const series = await api.invoke("series:create", {
        name,
        guidance,
        ...(chosen ? { format: chosen.kind } : {}),
        characterIds,
        productIds,
        environmentIds,
        models,
      });
      await refreshWorkspace();
      for (const clear of [
        clearFormat,
        clearName,
        clearGuidance,
        clearCharacters,
        clearProducts,
        clearEnvironments,
        clearModels,
      ])
        clear();
      await navigate({ to: "/series/$seriesId", params: { seriesId: series.id } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="@container mx-auto max-w-4xl px-8 pt-[7vh] pb-16">
      <h1 className="mb-6 text-center text-2xl font-semibold text-balance">
        Bạn muốn làm video gì?
      </h1>
      <div className="mx-auto max-w-2xl">
        <Composer
          value={guidance}
          onChange={setGuidance}
          onSubmit={create}
          busy={busy}
          rows={4}
          textareaRef={textareaRef}
          placeholder={chosen?.placeholder ?? PLACEHOLDER}
          submitLabel="Tạo series"
          onDropFiles={dropImages}
          dropHint="Thả ảnh để lưu thành bối cảnh"
          header={
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên series (không bắt buộc)"
              aria-label="Tên series"
              className="block w-full border-b bg-transparent px-4 py-3 font-medium outline-none placeholder:font-normal placeholder:text-placeholder"
            />
          }
        >
          <div className="flex flex-col gap-2 px-1.5 pb-0.5">
            <SeriesAssetFields
              value={{ characterIds, productIds, environmentIds }}
              onChange={(next) => {
                setCharacterIds(next.characterIds);
                setProductIds(next.productIds);
                setEnvironmentIds(next.environmentIds);
              }}
            />
            <SeriesOutputFields models={models} onModels={setModels} />
          </div>
        </Composer>
        <p className="mt-3 text-center text-xs text-muted-foreground">
          {note ?? "Kéo thả ảnh bối cảnh bạn thích vào đây để dùng làm tham chiếu."}
        </p>
        {error && <p className="mt-3 text-destructive-foreground">{error}</p>}
      </div>
      <section className="mt-12">
        <h2 className="mb-3 text-sm font-medium">Thể loại</h2>
        <div className="mb-3">
          <FreeFormatRow chosen={format === null} onChoose={() => chooseFormat(null)} />
        </div>
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
          {FORMATS.map((f) => (
            <FormatCard
              key={f.kind}
              format={f}
              chosen={format === f.kind}
              onChoose={() => chooseFormat(f.kind)}
            />
          ))}
        </div>
      </section>
      {dropped && (
        <AssetDialog
          kind="environment"
          open
          initialImages={dropped}
          onOpenChange={(open) => !open && setDropped(null)}
          onCreated={(asset) => setEnvironmentIds([...environmentIds, asset.id])}
        />
      )}
    </div>
  );
}
