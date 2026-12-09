import { formatSeconds } from "@shared/board";
import {
  type BudgetPrices,
  budgetFix,
  fitsBudget,
  lengthRows,
  priceInEffect,
} from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import type { ModelKind, SeriesModels } from "@shared/models";
import { lengthChoices } from "@shared/series-guide";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type Choice, ChoiceChip } from "./choice-chip";

export const LENGTH_LABEL = "Độ dài";

export const PRICE_LABEL = "Giá mỗi video";

export const againstBudget = (priceUsd: number, usd: number) =>
  `${formatCost(priceUsd)} / ${formatCost(usd)}`;

export const rowPrice = (priceUsd: number, usd: number, fits: boolean) =>
  fits ? formatCost(priceUsd) : againstBudget(priceUsd, usd);

export interface PricedSeries {
  table: BudgetPrices;
  picked: SeriesModels | undefined;
  usd: number | undefined;
}

function lengthChoicesOf(value: number, priced: PricedSeries | null): Choice<number>[] {
  const lengths = lengthChoices(value);
  const usd = priced?.usd;
  if (!priced || usd === undefined) {
    return lengths.map((sec) => ({ value: sec, label: formatSeconds(sec) }));
  }
  return lengthRows(priced.table, priced.picked, usd, lengths).map((row) => ({
    value: row.seconds,
    label: formatSeconds(row.seconds),
    price: rowPrice(row.priceUsd, usd, row.fits),
    disabled: !row.fits && row.seconds !== value,
  }));
}

export function LengthChip({
  value,
  priced,
  disabled,
  onChange,
}: {
  value: number;
  priced: PricedSeries | null;
  disabled?: boolean;
  onChange: (seconds: number) => void;
}) {
  return (
    <ChoiceChip
      label={LENGTH_LABEL}
      value={value}
      disabled={disabled ?? false}
      choices={lengthChoicesOf(value, priced)}
      onChange={onChange}
    />
  );
}

export function VideoPrice({
  priced,
  seconds,
  onUseAuto,
  onShorten,
}: {
  priced: PricedSeries;
  seconds: number;
  onUseAuto: (kinds: ModelKind[]) => Promise<unknown>;
  onShorten: (seconds: number) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const { table, picked, usd } = priced;
  const priceUsd = priceInEffect(table, picked, usd, seconds);
  const over = usd !== undefined && !fitsBudget(priceUsd, usd);
  const fix = over ? budgetFix(table, picked, usd, seconds) : null;
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2">
      <span
        className={cn(
          "shrink-0 text-xs tabular-nums",
          over ? "text-destructive-foreground" : usd !== undefined && "text-muted-foreground",
        )}
      >
        Khoảng {usd === undefined ? formatCost(priceUsd) : againstBudget(priceUsd, usd)}
      </span>
      {fix && (
        <Button
          variant="outline"
          size="xs"
          disabled={busy}
          onClick={() =>
            void act(() => ("auto" in fix ? onUseAuto(fix.auto) : onShorten(fix.shortenTo)))
          }
        >
          {"auto" in fix ? "Dùng Tự động" : `Rút còn ${formatSeconds(fix.shortenTo)}`}
        </Button>
      )}
    </div>
  );
}
