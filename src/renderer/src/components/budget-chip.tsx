import { formatSeconds } from "@shared/board";
import {
  autoModel,
  type BudgetChoice,
  type BudgetModelId,
  type BudgetPrices,
  budgetRows,
  budgetTooSmall,
  choiceOf,
  choiceThatFits,
  isBudgetModelId,
  lengthFitsBudget,
  lengthForBudget,
  modelOfChoice,
  priceAtUsd,
  SHORTEST_BUDGET_SEC,
  shortestVideoUsd,
} from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import type { Series } from "@shared/ipc";
import { AUTO_LABEL, modelName, type SeriesModels } from "@shared/models";
import { lengthChoices, seriesTargetSec } from "@shared/series-guide";
import { Check } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { SettingChip } from "@/components/ui/setting-chip";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { refreshWorkspace } from "@/lib/workspace";

export const BUDGET_LABEL = "Ngân sách";

const amountOf = (text: string) => Number(text.trim().replace(",", "."));

const draftOf = (usd: number | undefined) => (usd === undefined ? "" : String(usd));

const NO_BUDGET = "Không";

const handPicked = (models: SeriesModels | undefined): BudgetChoice =>
  isBudgetModelId(models?.speech) ? models.speech : null;

export const seriesBudgetChoice = (series: Pick<Series, "budget" | "models">): BudgetChoice =>
  series.budget ? choiceOf(series.budget) : handPicked(series.models);

export interface Openable {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function SeriesBudgetPanel({ series, onDone }: { series: Series; onDone: () => void }) {
  const [table, tableError] = usePrices(() => api.invoke("series:budget-prices", series.id));
  const save = async (asked: BudgetAsked | null) => {
    await api.invoke("series:set-budget", {
      seriesId: series.id,
      usd: asked?.usd ?? null,
      ...(asked ? { seconds: asked.seconds, model: asked.choice } : {}),
    });
    await refreshWorkspace();
    onDone();
  };
  return (
    <BudgetPanel
      usd={series.budget?.usd}
      targetSec={seriesTargetSec(series)}
      choice={seriesBudgetChoice(series)}
      table={table}
      tableError={tableError}
      onSave={save}
    />
  );
}

export function BudgetChip({ series, open, onOpenChange }: { series: Series } & Openable) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={<SettingChip aria-label={BUDGET_LABEL} value={chipValue(series.budget?.usd)} />}
      />
      <PopoverPopup side="bottom" className="w-96">
        {open && <SeriesBudgetPanel series={series} onDone={() => onOpenChange(false)} />}
      </PopoverPopup>
    </Popover>
  );
}

export function BudgetPopover({
  series,
  open,
  onOpenChange,
  anchor,
}: { series: Series; anchor: Element | null } & Openable) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverPopup side="bottom" className="w-96" anchor={anchor}>
        {open && <SeriesBudgetPanel series={series} onDone={() => onOpenChange(false)} />}
      </PopoverPopup>
    </Popover>
  );
}

export interface NewSeriesBudget {
  usd: number;
  model: BudgetModelId;
  auto: boolean;
  seconds?: number;
}

export function NewSeriesBudgetChip({
  value,
  onChange,
  models,
  targetSec,
  open,
  onOpenChange,
}: {
  value: NewSeriesBudget | null;
  onChange: (value: NewSeriesBudget | null) => void;
  models: SeriesModels;
  targetSec: number;
} & Openable) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={<SettingChip aria-label={BUDGET_LABEL} value={chipValue(value?.usd)} />}
      />
      <PopoverPopup side="bottom" className="w-96">
        {open && (
          <NewSeriesBudgetPanel
            value={value}
            onChange={(next) => {
              onChange(next);
              onOpenChange(false);
            }}
            models={models}
            targetSec={targetSec}
          />
        )}
      </PopoverPopup>
    </Popover>
  );
}

function NewSeriesBudgetPanel({
  value,
  onChange,
  models,
  targetSec,
}: {
  value: NewSeriesBudget | null;
  onChange: (value: NewSeriesBudget | null) => void;
  models: SeriesModels;
  targetSec: number;
}) {
  const [table, tableError] = usePrices(() => api.invoke("series:new-budget-prices", models));
  const save = async (asked: BudgetAsked | null) => {
    onChange(
      asked && table
        ? {
            usd: asked.usd,
            model: modelOfChoice(asked.choice, asked.usd, asked.seconds, table),
            auto: asked.choice === null,
            ...(asked.picked ? { seconds: asked.seconds } : {}),
          }
        : null,
    );
  };
  return (
    <BudgetPanel
      usd={value?.usd}
      targetSec={value?.seconds ?? targetSec}
      choice={value ? (value.auto ? null : value.model) : handPicked(models)}
      table={table}
      tableError={tableError}
      onSave={save}
    />
  );
}

const chipValue = (usd: number | undefined) => (usd === undefined ? NO_BUDGET : formatCost(usd));

function usePrices(load: () => Promise<BudgetPrices>): [BudgetPrices | null, string | null] {
  const [table, setTable] = useState<BudgetPrices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    let live = true;
    loader
      .current()
      .then((prices) => live && setTable(prices))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);
  return [table, error];
}

export function useSeriesBudgetPrices(series: Series | undefined): BudgetPrices | null {
  const [table, setTable] = useState<BudgetPrices | null>(null);
  const id = series?.id;
  const withBudget = Boolean(series?.budget);
  const changed = series?.updatedAt;
  useEffect(() => {
    if (!id || !withBudget) return setTable(null);
    let live = true;
    void changed;
    api
      .invoke("series:budget-prices", id)
      .then((prices) => live && setTable(prices))
      .catch(() => live && setTable(null));
    return () => {
      live = false;
    };
  }, [id, withBudget, changed]);
  return table;
}

interface BudgetAsked {
  usd: number;
  seconds: number;
  picked: boolean;
  choice: BudgetChoice;
}

function BudgetPanel({
  usd,
  targetSec,
  choice,
  table,
  tableError,
  onSave,
}: {
  usd: number | undefined;
  targetSec: number;
  choice: BudgetChoice;
  table: BudgetPrices | null;
  tableError: string | null;
  onSave: (asked: BudgetAsked | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(draftOf(usd));
  const [pickedSec, setPickedSec] = useState<number | null>(null);
  const [selected, setSelected] = useState<BudgetChoice>(choice);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  const amount = amountOf(draft);
  const valid = amount > 0;
  const tooSmall = Boolean(table && valid && budgetTooSmall(amount, table));
  const seconds =
    table && valid && !tooSmall
      ? pickedSec !== null && lengthFitsBudget(amount, pickedSec, table)
        ? pickedSec
        : lengthForBudget(amount, targetSec, table)
      : null;
  const shown = table && seconds !== null ? choiceThatFits(selected, amount, seconds, table) : null;

  const save = async (asked: BudgetAsked | null) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(asked);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const saveAmount = () =>
    seconds !== null &&
    void save({
      usd: amount,
      seconds,
      picked: pickedSec !== null && pickedSec === seconds,
      choice: shown,
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId}>Mỗi video</label>
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">$</span>
          <Input
            id={inputId}
            inputMode="decimal"
            size="sm"
            className="w-24"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveAmount();
            }}
          />
        </span>
      </div>
      {table && tooSmall && (
        <p className="text-muted-foreground">
          Video ngắn nhất {SHORTEST_BUDGET_SEC} giây cần khoảng{" "}
          {formatCost(shortestVideoUsd(table))}
        </p>
      )}
      {table && seconds !== null && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {lengthChoices(targetSec).map((sec) => (
              <Button
                key={sec}
                variant="outline"
                size="xs"
                className={cn(sec === seconds && "border-ring bg-accent font-medium")}
                disabled={!lengthFitsBudget(amount, sec, table)}
                aria-pressed={sec === seconds}
                onClick={() => setPickedSec(sec)}
              >
                {formatSeconds(sec)}
              </Button>
            ))}
          </div>
          <ModelChoices
            usd={amount}
            seconds={seconds}
            table={table}
            selected={shown}
            onSelect={setSelected}
          />
        </>
      )}
      {(error ?? tableError) && (
        <p className="text-destructive-foreground">{error ?? tableError}</p>
      )}
      <div className="flex justify-end gap-2">
        {usd !== undefined && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(null)}>
            Bỏ ngân sách
          </Button>
        )}
        <Button size="sm" disabled={busy || seconds === null} onClick={saveAmount}>
          Lưu
        </Button>
      </div>
    </div>
  );
}

function ModelChoices({
  usd,
  seconds,
  table,
  selected,
  onSelect,
}: {
  usd: number;
  seconds: number;
  table: BudgetPrices;
  selected: BudgetChoice;
  onSelect: (choice: BudgetChoice) => void;
}) {
  const followed = autoModel(usd, seconds, table);
  const group = useId();
  return (
    <fieldset className="flex flex-col">
      <legend className="sr-only">Video nhân vật nói</legend>
      <ChoiceRow
        group={group}
        checked={selected === null}
        fits
        onSelect={() => onSelect(null)}
        name={AUTO_LABEL}
        note={modelName("speech", followed)}
        price={formatCost(priceAtUsd(seconds, followed, table, usd))}
      />
      {budgetRows(usd, seconds, table).map((row) => (
        <ChoiceRow
          key={row.model}
          group={group}
          checked={selected === row.model}
          fits={row.fits}
          onSelect={() => onSelect(row.model)}
          name={modelName("speech", row.model)}
          note={
            !row.fits && row.longestSec >= SHORTEST_BUDGET_SEC
              ? `dài nhất ${formatSeconds(row.longestSec)}`
              : undefined
          }
          price={formatCost(row.priceUsd)}
        />
      ))}
    </fieldset>
  );
}

function ChoiceRow({
  group,
  checked,
  fits,
  onSelect,
  name,
  note,
  price,
}: {
  group: string;
  checked: boolean;
  fits: boolean;
  onSelect: () => void;
  name: string;
  note?: string | undefined;
  price: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset",
        checked ? "bg-accent" : "cursor-pointer hover:bg-accent/50",
        !fits && "cursor-default text-muted-foreground hover:bg-transparent",
      )}
    >
      <input
        type="radio"
        name={group}
        className="sr-only"
        checked={checked}
        disabled={!fits}
        onChange={onSelect}
      />
      <Check aria-hidden className={cn("size-3.5 shrink-0", !checked && "invisible")} />
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span className={cn("truncate", fits && "font-medium")}>{name}</span>
        {note && <span className="shrink-0 text-xs text-muted-foreground">{note}</span>}
      </span>
      <span className="shrink-0 tabular-nums">{price}</span>
    </label>
  );
}
