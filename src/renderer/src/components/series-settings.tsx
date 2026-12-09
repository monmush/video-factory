import { formatSeconds } from "@shared/board";
import { picksFit } from "@shared/cost/budget";
import { availableFormat } from "@shared/formats";
import type { Series, SeriesUpdate } from "@shared/ipc";
import {
  GUIDE_SLOT_LABEL,
  GUIDE_SLOTS,
  type GuideEdit,
  type GuideLine,
  type GuideQuestion,
  type GuideSlot,
  guideFromText,
  lengthChoices,
  missingCast,
  PRODUCT_MENTION_LABEL,
  PRODUCT_MENTIONS,
  seriesTargetSec,
} from "@shared/series-guide";
import { Plus, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { SeriesAssetFields, type SeriesAssetIds } from "@/components/asset-picker";
import { BudgetChip, useSeriesBudgetPrices } from "@/components/budget-chip";
import { FormatSummary } from "@/components/format-card";
import { SeriesBookendFields } from "@/components/series-bookends";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
import { SettingChip } from "@/components/ui/setting-chip";
import { Textarea } from "@/components/ui/textarea";
import { SeriesOutputFields, seriesModelsView } from "@/components/video-model-menu";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { type GuideDraft, useGuideDraft } from "@/lib/guide-draft";
import { isImeComposing } from "@/lib/ime";
import { cn } from "@/lib/utils";
import { refreshWorkspace } from "@/lib/workspace";

type SeriesChange = Omit<SeriesUpdate, "id">;

export interface SeriesSaver {
  save: (change: SeriesChange) => Promise<boolean>;
  run: (call: () => Promise<unknown>) => Promise<boolean>;
  error: string | null;
  fail: (message: string) => void;
}

export function useSeriesSaver(seriesId: string): SeriesSaver {
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [error, setError] = useState<string | null>(null);
  const run = useCallback((call: () => Promise<unknown>) => {
    const next = queue.current.then(async () => {
      try {
        await call();
        await refreshWorkspace();
        setError(null);
        return true;
      } catch (e) {
        setError(errorMessage(e));
        return false;
      }
    });
    queue.current = next;
    return next;
  }, []);
  const save = useCallback(
    (change: SeriesChange) => run(() => api.invoke("series:update", { id: seriesId, ...change })),
    [run, seriesId],
  );
  return { save, run, error, fail: setError };
}

function useTextDraft(saved: string, send: (text: string) => void, allowEmpty: boolean) {
  const [draft, setDraft] = useState(saved);
  const base = useRef(saved);
  const focused = useRef(false);
  const latest = useRef({ draft, saved, send, allowEmpty });
  latest.current = { draft, saved, send, allowEmpty };

  const commit = useCallback(() => {
    const text = latest.current.draft.trim();
    if (text === base.current.trim()) return false;
    if (!text && !latest.current.allowEmpty) return false;
    base.current = text;
    latest.current.send(text);
    return true;
  }, []);

  useEffect(() => {
    if (focused.current || latest.current.draft.trim() !== base.current.trim()) return;
    base.current = saved;
    setDraft(saved);
  }, [saved]);

  useEffect(() => () => void commit(), [commit]);

  return {
    draft,
    setDraft,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      if (commit()) return;
      base.current = latest.current.saved;
      setDraft(latest.current.saved);
    },
  };
}

export function SeriesNameField({ series, save }: { series: Series; save: SeriesSaver["save"] }) {
  const name = useTextDraft(series.name, (text) => void save({ name: text }), false);
  return (
    <input
      aria-label="Tên series"
      value={name.draft}
      onChange={(e) => name.setDraft(e.target.value)}
      onFocus={name.onFocus}
      onBlur={name.onBlur}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isImeComposing(e)) e.currentTarget.blur();
      }}
      className="-mx-1.5 h-10 min-w-0 flex-1 truncate rounded-lg border border-transparent bg-transparent px-1.5 text-2xl font-semibold text-foreground outline-none ring-ring/24 transition-shadow hover:border-input focus-visible:border-ring focus-visible:ring-[3px]"
    />
  );
}

const ASSET_FIELDS = ["characterIds", "productIds", "environmentIds"] as const;

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

function firstGuideEdit(series: Series, edit: GuideEdit): GuideEdit {
  return {
    targetSec: seriesTargetSec(series),
    ...edit,
    confirm: true,
    seen: guideFromText(series.guidance),
  };
}

export function SeriesSettings({ series, saver }: { series: Series; saver: SeriesSaver }) {
  const { draft, retry } = useGuideDraft(series);
  const drafting = draft?.state === "drafting";
  const guide = series.guide ?? guideFromText(series.guidance);
  const unconfirmed = Boolean(series.guide && !series.guide.confirmedAt);
  const missing = missingCast(series.guide, series.characterIds.length);
  const targetSec = seriesTargetSec(series);

  const saveGuide = (edit: GuideEdit) =>
    saver.save({ guide: series.guide ? edit : firstGuideEdit(series, edit) });

  const [budgetOpen, setBudgetOpen] = useState(false);
  const prices = useSeriesBudgetPrices(series);
  const budgetAt =
    series.budget && prices ? { table: prices, usd: series.budget.usd, seconds: targetSec } : null;
  const lengthAffordable = (sec: number) =>
    !budgetAt || picksFit(budgetAt.table, series.models, budgetAt.usd, sec);

  const saveAssets = (next: SeriesAssetIds) => {
    const field = ASSET_FIELDS.find((f) => !sameIds(next[f], series[f]));
    if (field) void saver.save({ [field]: next[field] });
  };

  return (
    <section
      aria-label="Thiết lập series"
      className="grid min-w-0 grid-cols-1 items-start gap-x-12 gap-y-8 @3xl:grid-cols-2"
    >
      <SettingsGroup title="Thành phần">
        <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3">
          <span className="flex h-7 items-center text-xs text-muted-foreground">Thể loại</span>
          <div className="flex min-h-7 items-center">
            <FormatSummary format={availableFormat(series.format)} />
          </div>
        </div>
        <SeriesAssetFields
          value={{
            characterIds: series.characterIds,
            productIds: series.productIds,
            environmentIds: series.environmentIds,
          }}
          onChange={saveAssets}
        />
        {missing > 0 && (
          <p className="text-muted-foreground">
            Mô tả có {series.guide?.castMentioned ?? 0} nhân vật, mới chọn{" "}
            {series.characterIds.length}
          </p>
        )}
      </SettingsGroup>

      <SettingsGroup title="Video">
        <SeriesOutputFields
          models={series.models}
          onModels={(models) => void saver.save({ models })}
          view={seriesModelsView(series.format, series.models, budgetAt)}
          budget={<BudgetChip series={series} open={budgetOpen} onOpenChange={setBudgetOpen} />}
          length={
            <Guessed guessed={unconfirmed && guide.targetSecGuessed}>
              <ChoiceChip
                label="Độ dài"
                value={targetSec}
                disabled={drafting}
                choices={lengthChoices(targetSec).map((sec) => ({
                  value: sec,
                  label: formatSeconds(sec),
                  disabled: !lengthAffordable(sec),
                }))}
                onChange={(sec) => void saveGuide({ targetSec: sec })}
              />
            </Guessed>
          }
        />
        {series.productIds.length > 0 && (
          <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
            <FieldLabel>Nhắc sản phẩm</FieldLabel>
            <Guessed guessed={unconfirmed && guide.productMentionGuessed}>
              <ChoiceChip
                label="Nhắc sản phẩm"
                value={guide.productMention}
                disabled={drafting}
                choices={PRODUCT_MENTIONS.map((m) => ({
                  value: m,
                  label: PRODUCT_MENTION_LABEL[m],
                }))}
                onChange={(productMention) => void saveGuide({ productMention })}
              />
            </Guessed>
          </div>
        )}
        <SeriesBookendFields
          seriesId={series.id}
          saved={series.bookends}
          onChange={(bookends) => saver.save({ bookends })}
          onError={saver.fail}
        />
      </SettingsGroup>

      <DirectionGroup
        series={series}
        draft={draft}
        retry={retry}
        saver={saver}
        saveGuide={saveGuide}
      />

      {saver.error && <p className="col-span-full text-destructive-foreground">{saver.error}</p>}
    </section>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="mb-1.5 text-xs font-medium">
        {title}
      </h2>
      {children}
    </section>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-xs leading-tight text-muted-foreground">{children}</span>;
}

function Guessed({ guessed, children }: { guessed?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {children}
      {guessed && <GuessedTag />}
    </div>
  );
}

function GuessedTag() {
  return (
    <span className="shrink-0 rounded border px-1 text-2xs leading-4 text-muted-foreground">
      Tự động
    </span>
  );
}

function DirectionGroup({
  series,
  draft,
  retry,
  saver,
  saveGuide,
}: {
  series: Series;
  draft: GuideDraft | null;
  retry: () => void;
  saver: SeriesSaver;
  saveGuide: (edit: GuideEdit) => Promise<boolean>;
}) {
  const headingId = useId();
  const [opened, setOpened] = useState<GuideSlot[]>([]);
  const [focusSlot, setFocusSlot] = useState<GuideSlot | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const guide = series.guide ?? guideFromText(series.guidance);
  const unconfirmed = Boolean(series.guide && !series.guide.confirmedAt);
  const questionsOn = (slot: GuideSlot) =>
    unconfirmed ? (guide.questions ?? []).filter((q) => q.slot === slot) : [];
  const shown = GUIDE_SLOTS.filter(
    (slot) =>
      guide.lines[slot]?.text.trim() || questionsOn(slot).length > 0 || opened.includes(slot),
  );
  const empty = GUIDE_SLOTS.filter((slot) => !shown.includes(slot));

  const answer = async (questionId: string, option: number | null) => {
    setBusy(true);
    const done = await saver.run(() =>
      api.invoke("series:answer-guide", { id: series.id, questionId, option }),
    );
    setBusy(false);
    if (done) requestAnimationFrame(() => confirmButton.current?.focus());
  };

  const open = (slot: GuideSlot) => {
    setOpened((slots) => [...slots, slot]);
    setFocusSlot(slot);
  };

  return (
    <section
      aria-labelledby={headingId}
      className={cn("col-span-full flex flex-col gap-3", unconfirmed && "rounded-lg border p-3")}
    >
      <h2 id={headingId} className="text-xs font-medium">
        Định hướng
      </h2>
      {draft?.state === "drafting" ? (
        <p className="shimmer-text py-0.5">Đang đọc mô tả…</p>
      ) : (
        <>
          {draft?.state === "failed" && (
            <div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Chưa đọc được mô tả</span>
                <Button variant="ghost" size="xs" onClick={retry}>
                  Thử lại
                </Button>
              </div>
              <p className="text-destructive-foreground">{draft.error}</p>
            </div>
          )}
          {shown.length > 0 && (
            <div className="grid grid-cols-1 gap-x-12 gap-y-4 @3xl:grid-cols-2">
              {shown.map((slot) => (
                <GuideLineField
                  key={slot}
                  slot={slot}
                  line={guide.lines[slot]}
                  guessed={unconfirmed && Boolean(guide.lines[slot]?.guessed)}
                  questions={questionsOn(slot)}
                  busy={busy}
                  autoFocus={focusSlot === slot}
                  onSave={(text) => void saveGuide({ lines: { [slot]: text } })}
                  onAnswer={answer}
                  onFocused={() => setFocusSlot(null)}
                  onLeftEmpty={() => setOpened((slots) => slots.filter((s) => s !== slot))}
                />
              ))}
            </div>
          )}
          {(empty.length > 0 || unconfirmed) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {empty.length > 0 ? (
                <Menu>
                  <MenuTrigger render={<Button variant="ghost" size="sm" />}>
                    <Plus />
                    Thêm mục
                  </MenuTrigger>
                  <MenuPopup align="start" finalFocus={false}>
                    {empty.map((slot) => (
                      <MenuItem key={slot} onClick={() => open(slot)}>
                        {GUIDE_SLOT_LABEL[slot]}
                      </MenuItem>
                    ))}
                  </MenuPopup>
                </Menu>
              ) : (
                <span />
              )}
              {unconfirmed && (
                <Button
                  ref={confirmButton}
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void saver.save({ guide: { confirm: true } })}
                >
                  Xác nhận
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function GuideLineField({
  slot,
  line,
  guessed,
  questions,
  busy,
  autoFocus,
  onSave,
  onAnswer,
  onFocused,
  onLeftEmpty,
}: {
  slot: GuideSlot;
  line: GuideLine | undefined;
  guessed: boolean;
  questions: GuideQuestion[];
  busy: boolean;
  autoFocus: boolean;
  onSave: (text: string) => void;
  onAnswer: (questionId: string, option: number | null) => void;
  onFocused: () => void;
  onLeftEmpty: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const field = useTextDraft(line?.text ?? "", onSave, true);
  useEffect(() => {
    if (autoFocus) requestAnimationFrame(() => input.current?.focus());
  }, [autoFocus]);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="flex items-center gap-2 text-xs text-muted-foreground">
        {GUIDE_SLOT_LABEL[slot]}
        {guessed && <GuessedTag />}
      </label>
      <Textarea
        ref={input}
        id={id}
        value={field.draft}
        rows={3}
        className="field-sizing-content min-h-20 flex-1"
        onChange={(e) => field.setDraft(e.target.value)}
        onFocus={() => {
          field.onFocus();
          onFocused();
        }}
        onBlur={() => {
          field.onBlur();
          if (!field.draft.trim()) onLeftEmpty();
        }}
      />
      {questions.map((q) => (
        <Question key={q.id} question={q} busy={busy} onAnswer={onAnswer} />
      ))}
    </div>
  );
}

function Question({
  question,
  busy,
  onAnswer,
}: {
  question: GuideQuestion;
  busy: boolean;
  onAnswer: (questionId: string, option: number | null) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="mr-0.5">{question.ask}</span>
      {question.options.map((option, i) => (
        <Button
          key={option.text}
          variant="outline"
          size="xs"
          disabled={busy}
          title={option.text}
          onClick={() => onAnswer(question.id, i)}
        >
          {option.label}
        </Button>
      ))}
      <Button
        variant="ghost-muted"
        size="icon-xs"
        disabled={busy}
        aria-label="Bỏ qua câu hỏi"
        title="Bỏ qua câu hỏi"
        onClick={() => onAnswer(question.id, null)}
      >
        <X />
      </Button>
    </div>
  );
}

function ChoiceChip<T extends string | number>({
  label,
  value,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  choices: { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={
          <SettingChip
            aria-label={label}
            className="disabled:pointer-events-none disabled:opacity-64"
            value={choices.find((c) => c.value === value)?.label ?? String(value)}
          />
        }
      />
      <MenuPopup align="start">
        <MenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next !== value) onChange(next as T);
          }}
        >
          {choices.map((choice) => (
            <MenuRadioItem
              key={choice.value}
              value={choice.value}
              disabled={choice.disabled ?? false}
            >
              {choice.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
