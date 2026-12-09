import type { BudgetModelId } from "@shared/cost/budget";
import { type JobModels, resolvedModels, type SeriesModels } from "@shared/models";
import type { ReactNode } from "react";
import { BUDGET_LABEL } from "./budget-chip";
import { MODELS_LABEL, ModelsChip } from "./models-chip";

export interface BudgetField {
  chip: ReactNode;
  model: BudgetModelId | null;
  onOpen: () => void;
}

export const modelsFollowingBudget = (
  models: SeriesModels | undefined,
  model: BudgetModelId,
): JobModels => resolvedModels({ speech: model, motion: models?.motion ?? model });

export function SeriesOutputFields({
  models,
  onModels,
  budget,
  length,
}: {
  models: SeriesModels | undefined;
  onModels: (value: SeriesModels) => void;
  budget?: BudgetField;
  length?: ReactNode;
}) {
  const model = budget?.model ?? null;
  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {budget && (
        <>
          <span className="text-xs leading-tight text-muted-foreground">{BUDGET_LABEL}</span>
          <div className="flex min-w-0">{budget.chip}</div>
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
          {...(budget && model
            ? {
                followed: modelsFollowingBudget(models, model),
                budget: { model, onOpen: budget.onOpen },
              }
            : {})}
        />
      </div>
    </div>
  );
}
