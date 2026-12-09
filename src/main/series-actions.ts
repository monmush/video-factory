import type { ActivityEvent } from "../shared/activity";
import { availableFormat } from "../shared/formats";
import type { Series, Session } from "../shared/ipc";
import { directionText, seriesTargetSec } from "../shared/series-guide";
import { record, recordDerived } from "./activity";
import {
  type BudgetAsked,
  budgetChecked,
  newSeriesBudget,
  repickBudgetModel,
  setBudget,
} from "./budget";
import * as chat from "./chat/runtime";
import { draftGuide, draftSettled } from "./series-guide";
import {
  changeSeries,
  createSeries,
  createSession,
  getWorkspace,
  type NewSeriesDirection,
  newSeriesTargetSec,
  type SeriesChange,
} from "./store";
import * as video from "./video/runner";

const seriesSaved = (series: Series, created: boolean): ActivityEvent => ({
  name: "series-saved",
  created,
  seriesId: series.id,
  seriesName: series.name,
  guidance: series.guidance,
  direction: directionText(series),
  targetSec: seriesTargetSec(series),
  ...(series.models ? { models: series.models } : {}),
  characters: series.characterIds.length,
  products: series.productIds.length,
  places: series.environmentIds.length,
});

type NewSeriesInput = Parameters<typeof createSeries>[0];

async function budgetOfNew(
  asked: BudgetAsked,
  given: NewSeriesInput,
  direction: NewSeriesDirection | undefined,
) {
  const input = typeof given === "function" ? given(await getWorkspace()) : given;
  const format = availableFormat(input.format);
  return newSeriesBudget(asked, input.models, newSeriesTargetSec(format, direction));
}

export async function saveNewSeries(
  input: NewSeriesInput,
  direction?: NewSeriesDirection,
  budget?: BudgetAsked,
): Promise<Series> {
  const startingBudget = budget ? await budgetOfNew(budget, input, direction) : undefined;
  const series = await createSeries(input, direction, startingBudget);
  recordDerived(() => [seriesSaved(series, true)]);
  if (!series.guide) {
    void draftGuide(series.id).catch((e) => console.warn("[series] draft failed:", e.message));
  }
  if (!budget) return series;
  const saved = budgetOnceDrafted(series.id, budget);
  if (!series.guide && series.guidance) {
    void saved.catch((e) => console.warn("[budget] new series:", e.message));
    return series;
  }
  await saved;
  return (await getWorkspace()).series.find((s) => s.id === series.id) ?? series;
}

async function budgetOnceDrafted(seriesId: string, { usd, seconds, model }: BudgetAsked) {
  await draftSettled(seriesId);
  const now = (await getWorkspace()).series.find((s) => s.id === seriesId);
  if (now?.budget?.usd !== usd) return;
  await setBudget(seriesId, usd, seconds, model);
}

export async function saveSeriesChange(
  id: string,
  derive: Parameters<typeof changeSeries>[1],
): Promise<Series> {
  let asked: SeriesChange = {};
  const series = await changeSeries(id, async (current, ws) => {
    asked = await budgetChecked(current, await derive(current, ws));
    return asked;
  });
  recordDerived(() => [seriesSaved(series, false)]);
  if (asked.models !== undefined) {
    void video.followModels(series.id).catch((e) => console.warn("[video] models:", e.message));
  }
  if (series.budget && (asked.models !== undefined || asked.guide?.targetSec !== undefined)) {
    void repickBudgetModel(series.id).catch((e) => console.warn("[budget] repick:", e.message));
  }
  return series;
}

export async function startSession(input: {
  seriesId: string;
  request?: string;
  name?: string;
}): Promise<Session> {
  const session = await createSession(input);
  record({
    name: "session-created",
    sessionId: session.id,
    seriesId: session.seriesId,
    sessionName: session.name,
    request: session.request ?? "",
  });
  if (session.request) await chat.startFromRequest(session.id);
  return session;
}
