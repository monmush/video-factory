import { kindsMade } from "@shared/cost/before-staging";
import {
  type BudgetPrices,
  fitsBudget,
  type KindRow,
  kindRows,
  kindsOf,
  modelsInEffect,
} from "@shared/cost/budget";
import { formatCost } from "@shared/credits";
import { type FormatKind, isSpeakerUnseen } from "@shared/formats";
import { AUTO_MODELS, type JobModels, type ModelKind, type SeriesModels } from "@shared/models";
import type { ReactNode } from "react";
import { BUDGET_LABEL } from "./budget-chip";
import { type KindPricing, MODELS_LABEL, ModelsChip } from "./models-chip";

export interface SeriesModelsView {
  followed: JobModels;
  kinds: readonly ModelKind[];
  pricing?: KindPricing;
}

export interface BudgetAt {
  table: BudgetPrices;
  usd: number;
  seconds: number;
}

function pricingUnder(budget: BudgetAt, picked: SeriesModels | undefined): KindPricing {
  const rows = new Map<ModelKind, { auto: KindRow; models: Map<string, KindRow> }>();
  const rowsOf = (kind: ModelKind) => {
    const known = rows.get(kind);
    if (known) return known;
    const made = kindRows(budget.table, picked, kind, budget.usd, budget.seconds);
    const entry = { auto: made.auto, models: new Map(made.models.map((r) => [r.id, r])) };
    rows.set(kind, entry);
    return entry;
  };
  const rowOf = (kind: ModelKind, id: string) => rowsOf(kind).models.get(id);
  return {
    priceOf: (kind, id) => {
      const row = rowOf(kind, id);
      return row ? formatCost(row.priceUsd) : "";
    },
    autoPriceOf: (kind) => formatCost(rowsOf(kind).auto.priceUsd),
    allowed: (kind, id) => {
      const row = rowOf(kind, id);
      return row ? fitsBudget(row.priceUsd, budget.usd) : false;
    },
  };
}

export function seriesModelsView(
  format: FormatKind | null | undefined,
  picked: SeriesModels | undefined,
  budget: BudgetAt | null,
): SeriesModelsView {
  if (!budget) {
    return { followed: AUTO_MODELS, kinds: kindsMade(!isSpeakerUnseen(format)) };
  }
  return {
    followed: modelsInEffect(budget.table, picked, budget.usd, budget.seconds),
    kinds: kindsOf(budget.table),
    pricing: pricingUnder(budget, picked),
  };
}

export function SeriesOutputFields({
  models,
  onModels,
  view,
  budget,
  length,
}: {
  models: SeriesModels | undefined;
  onModels: (value: SeriesModels) => void;
  view: SeriesModelsView;
  budget?: ReactNode;
  length?: ReactNode;
}) {
  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {budget && (
        <>
          <span className="text-xs leading-tight text-muted-foreground">{BUDGET_LABEL}</span>
          <div className="flex min-w-0">{budget}</div>
        </>
      )}
      {length && (
        <>
          <span className="text-xs leading-tight text-muted-foreground">Độ dài</span>
          <div className="flex min-w-0">{length}</div>
        </>
      )}
      <span className="text-xs leading-tight text-muted-foreground">{MODELS_LABEL}</span>
      <div className="flex min-w-0">
        <ModelsChip
          value={models}
          onChange={onModels}
          labelled={false}
          followed={view.followed}
          kinds={view.kinds}
          pricing={view.pricing}
        />
      </div>
    </div>
  );
}
