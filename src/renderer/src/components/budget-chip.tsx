import { formatSeconds } from "@shared/board";
import {
  budgetRows,
  budgetTooSmall,
  lengthFitsBudget,
  lengthForBudget,
  type PerSecByModel,
  SHORTEST_BUDGET_SEC,
  shortestVideoUsd,
  videoPickedByHand,
} from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import type { Series } from "@shared/ipc";
import { modelName } from "@shared/models";
import { lengthChoices, seriesTargetSec } from "@shared/series-guide";
import { useEffect, useId, useState } from "react";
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

export function BudgetChip({ series }: { series: Series }) {
  const [open, setOpen] = useState(false);
  const usd = series.budget?.usd;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <SettingChip
            aria-label={BUDGET_LABEL}
            value={usd === undefined ? NO_BUDGET : formatCost(usd)}
          />
        }
      />
      <PopoverPopup side="bottom" className="w-96">
        {open && <BudgetPanel series={series} onDone={() => setOpen(false)} />}
      </PopoverPopup>
    </Popover>
  );
}

function BudgetPanel({ series, onDone }: { series: Series; onDone: () => void }) {
  const [table, setTable] = useState<PerSecByModel | null>(null);
  const [draft, setDraft] = useState(draftOf(series.budget?.usd));
  const [pickedSec, setPickedSec] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  useEffect(() => {
    let live = true;
    api
      .invoke("series:budget-prices", series.id)
      .then((prices) => live && setTable(prices))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [series.id]);

  const amount = amountOf(draft);
  const valid = amount > 0;
  const tooSmall = Boolean(table && valid && budgetTooSmall(amount, table));
  const seconds =
    table && valid && !tooSmall
      ? pickedSec !== null && lengthFitsBudget(amount, pickedSec, table)
        ? pickedSec
        : lengthForBudget(amount, seriesTargetSec(series), table)
      : null;

  const save = async (usd: number | null, sec?: number) => {
    setBusy(true);
    setError(null);
    try {
      await api.invoke("series:set-budget", {
        seriesId: series.id,
        usd,
        ...(sec === undefined ? {} : { seconds: sec }),
      });
      await refreshWorkspace();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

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
              if (e.key === "Enter" && seconds !== null) void save(amount, seconds);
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
            {lengthChoices(seriesTargetSec(series)).map((sec) => (
              <Button
                key={sec}
                variant={sec === seconds ? "secondary" : "outline"}
                size="xs"
                disabled={!lengthFitsBudget(amount, sec, table)}
                aria-pressed={sec === seconds}
                onClick={() => setPickedSec(sec)}
              >
                {formatSeconds(sec)}
              </Button>
            ))}
          </div>
          <ul className="flex flex-col">
            {budgetRows(amount, seconds, table, videoPickedByHand(series.models)).map((row) => (
              <li
                key={row.model}
                className={cn(
                  "flex items-baseline justify-between gap-3 rounded-md px-2 py-1.5",
                  row.auto && "bg-accent",
                  !row.fits && "text-muted-foreground",
                )}
              >
                <span className="min-w-0">
                  <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                    <span className="font-medium">{modelName("speech", row.model)}</span>
                    {row.auto && (
                      <span className="text-xs text-muted-foreground">Tự động chọn</span>
                    )}
                  </span>
                  {row.longestSec >= SHORTEST_BUDGET_SEC && (
                    <span className="block text-xs text-muted-foreground">
                      dài nhất {formatSeconds(row.longestSec)}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums">{formatCost(row.priceUsd)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="text-destructive-foreground">{error}</p>}
      <div className="flex justify-end gap-2">
        {series.budget && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(null)}>
            Bỏ ngân sách
          </Button>
        )}
        <Button
          size="sm"
          disabled={busy || seconds === null}
          onClick={() => seconds !== null && void save(amount, seconds)}
        >
          Lưu
        </Button>
      </div>
    </div>
  );
}
