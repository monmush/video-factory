import { seriesBookends } from "./bookends";
import { pickedWhenBudgetHeldIt, seriesBudget } from "./cost/budget";
import { isAvailableFormatKind } from "./formats";
import type { Series } from "./ipc";
import { seriesModels } from "./models";

export type SavedSeries = Partial<Series> &
  Pick<Series, "id"> & { videoModel?: unknown; resolution?: unknown; mediaLevel?: unknown };

export function withoutOldSeriesFields(saved: SavedSeries): Series {
  const {
    videoModel: _model,
    resolution: _size,
    mediaLevel: _level,
    models,
    bookends: savedBookends,
    budget: savedBudget,
    format,
    ...series
  } = saved;
  const bookends = seriesBookends(savedBookends);
  const budget = seriesBudget(savedBudget);
  const picked = seriesModels({ ...seriesModels(models), ...pickedWhenBudgetHeldIt(savedBudget) });
  return {
    ...(series as Series),
    characterIds: series.characterIds ?? [],
    productIds: series.productIds ?? [],
    environmentIds: series.environmentIds ?? [],
    ...(isAvailableFormatKind(format) ? { format } : {}),
    ...(picked ? { models: picked } : {}),
    ...(bookends ? { bookends } : {}),
    ...(budget ? { budget } : {}),
  };
}
