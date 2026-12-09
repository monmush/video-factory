import { seriesBookends } from "./bookends";
import { isBudgetModelId, type SeriesBudget, seriesBudget } from "./cost/budget";
import { isAvailableFormatKind } from "./formats";
import type { Series } from "./ipc";
import { type SeriesModels, seriesModels } from "./models";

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
  const { budget, picked } = speechChosenInBudget(seriesBudget(savedBudget), seriesModels(models));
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

export function speechChosenInBudget(
  budget: SeriesBudget | undefined,
  models: SeriesModels | undefined,
): { budget: SeriesBudget | undefined; picked: SeriesModels | undefined } {
  if (!budget || !models?.speech) return { budget, picked: models };
  const { speech, ...rest } = models;
  const picked = Object.keys(rest).length ? rest : undefined;
  return isBudgetModelId(speech)
    ? { budget: { ...budget, model: speech, auto: false }, picked }
    : { budget: { ...budget, auto: true }, picked };
}
