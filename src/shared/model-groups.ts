export const MODEL_GROUPS = ["standard", "budget"] as const;

export type ModelGroup = (typeof MODEL_GROUPS)[number];

export const MODEL_GROUP_LABEL: Readonly<Record<ModelGroup, string>> = {
  standard: "Tiêu chuẩn",
  budget: "Tiết kiệm",
};

export const RECOMMENDED_LABEL = "Đề xuất";

export interface Grouped {
  group?: ModelGroup;
  recommended?: boolean;
}

export interface ModelGroupRows<T> {
  label?: string;
  models: T[];
}

export function inGroups<T extends Grouped>(models: readonly T[]): ModelGroupRows<T>[] {
  const loose = models.filter((m) => !m.group);
  const grouped = MODEL_GROUPS.map((group) => ({
    label: MODEL_GROUP_LABEL[group],
    models: models.filter((m) => m.group === group),
  }));
  return [{ models: loose }, ...grouped].filter((g) => g.models.length > 0);
}

export const groupNote = (model: Grouped): string | undefined =>
  model.group
    ? [MODEL_GROUP_LABEL[model.group], ...(model.recommended ? [RECOMMENDED_LABEL] : [])].join(", ")
    : undefined;
