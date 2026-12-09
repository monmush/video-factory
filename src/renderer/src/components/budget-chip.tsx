import type { BudgetPrices } from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import type { AvailableFormatKind } from "@shared/formats";
import type { Series } from "@shared/ipc";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { SettingChip } from "@/components/ui/setting-chip";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { refreshWorkspace } from "@/lib/workspace";

export const BUDGET_LABEL = "Ngân sách";

const amountOf = (text: string) => Number(text.trim().replace(",", "."));

const draftOf = (usd: number | undefined) => (usd === undefined ? "" : String(usd));

const NO_BUDGET = "Không";

const chipValue = (usd: number | undefined) => (usd === undefined ? NO_BUDGET : formatCost(usd));

export interface Openable {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function AmountChip({
  usd,
  onSave,
  open,
  onOpenChange,
}: {
  usd: number | undefined;
  onSave: (usd: number | null) => Promise<void>;
} & Openable) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<SettingChip aria-label={BUDGET_LABEL} value={chipValue(usd)} />} />
      <PopoverPopup side="bottom" className="w-64">
        {open && (
          <AmountPanel
            usd={usd}
            onSave={async (next) => {
              await onSave(next);
              onOpenChange(false);
            }}
          />
        )}
      </PopoverPopup>
    </Popover>
  );
}

export function BudgetChip({ series, ...openable }: { series: Series } & Openable) {
  return (
    <AmountChip
      usd={series.budget?.usd}
      onSave={async (usd) => {
        await api.invoke("series:set-budget", { seriesId: series.id, usd });
        await refreshWorkspace();
      }}
      {...openable}
    />
  );
}

export interface NewSeriesBudget {
  usd: number;
}

export function NewSeriesBudgetChip({
  value,
  onChange,
  ...openable
}: {
  value: NewSeriesBudget | null;
  onChange: (value: NewSeriesBudget | null) => void;
} & Openable) {
  return (
    <AmountChip
      usd={value?.usd}
      onSave={async (usd) => onChange(usd === null ? null : { usd })}
      {...openable}
    />
  );
}

function AmountPanel({
  usd,
  onSave,
}: {
  usd: number | undefined;
  onSave: (usd: number | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(draftOf(usd));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const amount = amountOf(draft);
  const valid = amount > 0;

  const save = async (next: number | null) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const saveAmount = () => valid && !busy && void save(amount);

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
      {error && <p className="text-destructive-foreground">{error}</p>}
      <div className="flex justify-end gap-2">
        {usd !== undefined && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(null)}>
            Bỏ ngân sách
          </Button>
        )}
        <Button size="sm" disabled={busy || !valid} onClick={saveAmount}>
          Lưu
        </Button>
      </div>
    </div>
  );
}

export function useSeriesPrices(series: Series | undefined): BudgetPrices | null {
  const [table, setTable] = useState<BudgetPrices | null>(null);
  const id = series?.id;
  const changed = series?.updatedAt;
  useEffect(() => {
    if (!id) return setTable(null);
    let live = true;
    void changed;
    api
      .invoke("series:budget-prices", id)
      .then((prices) => live && setTable(prices))
      .catch(() => live && setTable(null));
    return () => {
      live = false;
    };
  }, [id, changed]);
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
