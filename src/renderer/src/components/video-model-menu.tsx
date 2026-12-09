import { kindsMade } from "@shared/cost/before-staging";
import {
  type BudgetPrices,
  type KindRow,
  kindRows,
  kindsOf,
  modelsInEffect,
} from "@shared/cost/budget";
import { type FormatKind, isSpeakerUnseen } from "@shared/formats";
import { AUTO_MODELS, type JobModels, type ModelKind, type SeriesModels } from "@shared/models";
import type { ReactNode } from "react";
import { BUDGET_LABEL } from "./budget-chip";
import { type KindPricing, MODELS_LABEL, ModelsChip } from "./models-chip";
import { LENGTH_LABEL, PRICE_LABEL, rowPrice } from "./video-price";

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
      return row ? rowPrice(row.priceUsd, budget.usd, row.fits) : "";
    },
    autoPriceOf: (kind) => {
      const { auto } = rowsOf(kind);
      return rowPrice(auto.priceUsd, budget.usd, auto.fits);
    },
    allowed: (kind, id) => Boolean(rowOf(kind, id)?.fits) || picked?.[kind] === id,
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

function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="text-xs leading-tight text-muted-foreground">{label}</span>
      <div className="flex min-w-0">{children}</div>
    </>
  );
}

export function SeriesOutputFields({
  models,
  onModels,
  view,
  budget,
  length,
  price,
}: {
  models: SeriesModels | undefined;
  onModels: (value: SeriesModels) => void;
  view: SeriesModelsView;
  budget?: ReactNode;
  length?: ReactNode;
  price?: ReactNode;
}) {
  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {budget && <FieldRow label={BUDGET_LABEL}>{budget}</FieldRow>}
      {length && <FieldRow label={LENGTH_LABEL}>{length}</FieldRow>}
      <FieldRow label={MODELS_LABEL}>
        <ModelsChip
          value={models}
          onChange={onModels}
          labelled={false}
          followed={view.followed}
          kinds={view.kinds}
          pricing={view.pricing}
        />
      </FieldRow>
      {price && <FieldRow label={PRICE_LABEL}>{price}</FieldRow>}
    </div>
  );
}
