import type { JobModels, SeriesModels } from "@shared/models";
import type { ReactNode } from "react";
import { BUDGET_LABEL } from "./budget-chip";
import { MODELS_LABEL, ModelsChip } from "./models-chip";

export function SeriesOutputFields({
  models,
  onModels,
  followed,
  budget,
}: {
  models: SeriesModels | undefined;
  onModels: (value: SeriesModels) => void;
  followed?: JobModels;
  budget?: ReactNode;
}) {
  return (
    <div className="grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {budget && (
        <>
          <span className="text-xs leading-tight text-muted-foreground">{BUDGET_LABEL}</span>
          <div className="flex min-w-0">{budget}</div>
        </>
      )}
      <span className="text-xs leading-tight text-muted-foreground">{MODELS_LABEL}</span>
      <div className="flex min-w-0">
        <ModelsChip
          value={models}
          onChange={onModels}
          labelled={false}
          {...(followed ? { followed } : {})}
        />
      </div>
    </div>
  );
}
