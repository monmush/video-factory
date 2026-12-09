import { formatSeconds } from "@shared/board";
import {
  type BudgetPrices,
  budgetTooSmall,
  fitsBudget,
  kindsOf,
  kindsOverBudget,
  lengthFitsBudget,
  lengthForBudget,
  priceInEffect,
  SHORTEST_BUDGET_SEC,
  shortestVideoUsd,
} from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import type { AvailableFormatKind } from "@shared/formats";
import type { Series } from "@shared/ipc";
import { type ModelKind, modelName, type SeriesModels, withModel } from "@shared/models";
import { lengthChoices, seriesTargetSec } from "@shared/series-guide";
import { useEffect, useId, useRef, useState } from "react";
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

export const withoutKinds = (
  picked: SeriesModels | undefined,
  kinds: readonly ModelKind[],
): SeriesModels =>
  kinds.reduce<SeriesModels>((next, kind) => withModel(next, kind, null), picked ?? {});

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
      ...(asked ? { seconds: asked.seconds } : {}),
    });
    await refreshWorkspace();
    onDone();
  };
  const autoForKinds = async (kinds: readonly ModelKind[]) => {
    await api.invoke("series:update", {
      id: series.id,
      models: withoutKinds(series.models, kinds),
    });
    await refreshWorkspace();
  };
  return (
    <BudgetPanel
      usd={series.budget?.usd}
      targetSec={seriesTargetSec(series)}
      picked={series.models}
      table={table}
      tableError={tableError}
      onSave={save}
      onUseAuto={autoForKinds}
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

export interface NewSeriesBudget {
  usd: number;
  seconds?: number;
}

export function NewSeriesBudgetChip({
  value,
  onChange,
  models,
  onModels,
  table,
  targetSec,
  open,
  onOpenChange,
}: {
  value: NewSeriesBudget | null;
  onChange: (value: NewSeriesBudget | null) => void;
  models: SeriesModels;
  onModels: (models: SeriesModels) => void;
  table: BudgetPrices | null;
  targetSec: number;
} & Openable) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={<SettingChip aria-label={BUDGET_LABEL} value={chipValue(value?.usd)} />}
      />
      <PopoverPopup side="bottom" className="w-96">
        {open && (
          <BudgetPanel
            usd={value?.usd}
            targetSec={value?.seconds ?? targetSec}
            picked={models}
            table={table}
            tableError={null}
            onSave={async (asked) => {
              onChange(
                asked
                  ? { usd: asked.usd, ...(asked.picked ? { seconds: asked.seconds } : {}) }
                  : null,
              );
              onOpenChange(false);
            }}
            onUseAuto={async (kinds) => onModels(withoutKinds(models, kinds))}
          />
        )}
      </PopoverPopup>
    </Popover>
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

export function useNewSeriesPrices(format: AvailableFormatKind | null): BudgetPrices | null {
  const [table, setTable] = useState<BudgetPrices | null>(null);
  useEffect(() => {
    let live = true;
    api
      .invoke("series:new-budget-prices", format)
      .then((prices) => live && setTable(prices))
      .catch(() => live && setTable(null));
    return () => {
      live = false;
    };
  }, [format]);
  return table;
}

interface BudgetAsked {
  usd: number;
  seconds: number;
  picked: boolean;
}

const pickedNames = (table: BudgetPrices, picked: SeriesModels | undefined) =>
  kindsOf(table).flatMap((kind) => {
    const id = picked?.[kind];
    return id ? [modelName(kind, id)] : [];
  });

function BudgetPanel({
  usd,
  targetSec,
  picked,
  table,
  tableError,
  onSave,
  onUseAuto,
}: {
  usd: number | undefined;
  targetSec: number;
  picked: SeriesModels | undefined;
  table: BudgetPrices | null;
  tableError: string | null;
  onSave: (asked: BudgetAsked | null) => Promise<void>;
  onUseAuto: (kinds: readonly ModelKind[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState(draftOf(usd));
  const [pickedSec, setPickedSec] = useState<number | null>(null);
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
        : (lengthForBudget(amount, targetSec, table, picked) ??
          lengthForBudget(amount, targetSec, table))
      : null;
  const priceUsd = table && seconds !== null ? priceInEffect(table, picked, amount, seconds) : null;
  const over = priceUsd !== null && !fitsBudget(priceUsd, amount);
  const names = table ? pickedNames(table, picked) : [];

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (asked: BudgetAsked | null) => act(() => onSave(asked));
  const saveAmount = () =>
    seconds !== null &&
    !over &&
    void save({ usd: amount, seconds, picked: pickedSec !== null && pickedSec === seconds });
  const backToAuto = () =>
    table &&
    seconds !== null &&
    void act(() => onUseAuto(kindsOverBudget(table, picked, amount, seconds)));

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
      {table && seconds !== null && priceUsd !== null && (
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
          <div className="flex min-h-7 items-center justify-between gap-3">
            <span className={cn("shrink-0 tabular-nums", over && "text-destructive-foreground")}>
              Khoảng {formatCost(priceUsd)}
            </span>
            {over ? (
              <Button variant="outline" size="xs" disabled={busy} onClick={backToAuto}>
                Dùng Tự động
              </Button>
            ) : (
              names.length > 0 && (
                <span className="min-w-0 truncate text-muted-foreground">{names.join(", ")}</span>
              )
            )}
          </div>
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
        <Button size="sm" disabled={busy || seconds === null || over} onClick={saveAmount}>
          Lưu
        </Button>
      </div>
    </div>
  );
}
