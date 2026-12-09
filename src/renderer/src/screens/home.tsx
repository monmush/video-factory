import { withoutKinds } from "@shared/cost/budget";
import {
  availableFormat,
  byHandAfterPicking,
  castNote,
  type FilledByHand,
  FORMATS,
  type FormatKind,
  formatStarters,
  guidanceForChosenFormat,
  latestChoiceOnly,
  NOTHING_BY_HAND,
  startersForChosenFormat,
} from "@shared/formats";
import type { StagedImage } from "@shared/ipc";
import type { SeriesModels } from "@shared/models";
import { seriesTargetSec } from "@shared/series-guide";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AssetDialog } from "@/components/asset-dialog";
import { SeriesAssetFields } from "@/components/asset-picker";
import {
  type NewSeriesBudget,
  NewSeriesBudgetChip,
  useNewSeriesPrices,
} from "@/components/budget-chip";
import { Composer } from "@/components/composer";
import { FormatCard, FreeFormatRow } from "@/components/format-card";
import { SeriesOutputFields, seriesModelsView } from "@/components/video-model-menu";
import { LengthChip, VideoPrice } from "@/components/video-price";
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
  const [characterIds, setCharacterIds, clearCharacters, latestCharacterIds] = useDraft<string[]>(
    "series-new:characters",
    [],
  );
  const [productIds, setProductIds, clearProducts] = useDraft<string[]>("series-new:products", []);
  const [environmentIds, setEnvironmentIds, clearEnvironments, latestEnvironmentIds] = useDraft<
    string[]
  >("series-new:environments", []);
  const [byHand, setByHand, clearByHand, latestByHand] = useDraft<FilledByHand>(
    "series-new:by-hand",
    NOTHING_BY_HAND,
  );
  const choices = useRef(latestChoiceOnly());
  const filling = useRef<Promise<void>>(Promise.resolve());
  const [models, setModels, clearModels] = useDraft<SeriesModels>("series-new:models", {});
  const [budget, setBudget, clearBudget] = useDraft<NewSeriesBudget | null>(
    "series-new:budget",
    null,
  );
  const [length, setLength, clearLength] = useDraft<number | null>("series-new:length", null);
  const [budgetOpen, setBudgetOpen] = useState(false);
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

  const fillStarters = async (next: FormatKind | null, stillChosen: () => boolean) => {
    try {
      const present = next ? await api.invoke("starters:add", { force: false }) : [];
      if (next) await refreshWorkspace();
      if (!stillChosen()) return;
      const will = formatStarters(next);
      const kept = (ids: readonly string[]) => ids.filter((id) => present.includes(id));
      const hand = latestByHand();
      setCharacterIds((selected) =>
        startersForChosenFormat(selected, hand.cast, kept(will.characterIds)),
      );
      setEnvironmentIds((selected) =>
        startersForChosenFormat(selected, hand.place, kept(will.environmentIds)),
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const fillSample = (next: FormatKind | null) => {
    const filled = guidanceForChosenFormat(guidance, byHand.description, next);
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
    filling.current = fillStarters(next, choices.current.choose());
  };

  const pickAssets = (next: { characterIds: string[]; environmentIds: string[] }) => {
    setByHand((hand) =>
      byHandAfterPicking(
        hand,
        { characterIds: latestCharacterIds(), environmentIds: latestEnvironmentIds() },
        next,
      ),
    );
    setCharacterIds(next.characterIds);
    setEnvironmentIds(next.environmentIds);
  };

  const prices = useNewSeriesPrices(chosen?.kind ?? null);
  const seconds = length ?? seriesTargetSec({ format: chosen?.kind });
  const budgetAt = budget && prices ? { table: prices, usd: budget.usd, seconds } : null;
  const priced = prices ? { table: prices, picked: models, usd: budget?.usd } : null;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await filling.current;
      const series = await api.invoke("series:create", {
        name,
        guidance,
        ...(chosen ? { format: chosen.kind } : {}),
        characterIds: latestCharacterIds(),
        productIds,
        environmentIds: latestEnvironmentIds(),
        models,
        ...(budget ? { budget: { usd: budget.usd } } : {}),
        ...(length === null ? {} : { seconds: length }),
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
        clearBudget,
        clearLength,
        clearByHand,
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
          onChange={(text) => {
            setGuidance(text);
            setByHand((hand) => ({ ...hand, description: true }));
          }}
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
                pickAssets(next);
                setProductIds(next.productIds);
              }}
            />
            <SeriesOutputFields
              models={models}
              onModels={setModels}
              view={seriesModelsView(chosen?.kind, models, budgetAt)}
              budget={
                <NewSeriesBudgetChip
                  value={budget}
                  onChange={setBudget}
                  open={budgetOpen}
                  onOpenChange={setBudgetOpen}
                />
              }
              length={<LengthChip value={seconds} priced={priced} onChange={setLength} />}
              price={
                priced && (
                  <VideoPrice
                    priced={priced}
                    seconds={seconds}
                    onUseAuto={async (kinds) => setModels(withoutKinds(models, kinds))}
                    onShorten={async (sec) => setLength(sec)}
                  />
                )
              }
            />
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
          onCreated={(asset) =>
            pickAssets({
              characterIds: latestCharacterIds(),
              environmentIds: [...latestEnvironmentIds(), asset.id],
            })
          }
        />
      )}
    </div>
  );
}
