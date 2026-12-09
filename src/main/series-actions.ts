import type { ActivityEvent } from "../shared/activity";
import { availableFormat } from "../shared/formats";
import type { Series, Session } from "../shared/ipc";
import { directionText, seriesTargetSec } from "../shared/series-guide";
import { record, recordDerived } from "./activity";
import {
  type BudgetAsked,
  budgetChecked,
  lengthEdit,
  newSeriesBudget,
  repickAutoModels,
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
  return newSeriesBudget(asked, input.models, input.format, newSeriesTargetSec(format, direction));
}

export async function saveNewSeries(
  input: NewSeriesInput,
  direction?: NewSeriesDirection,
  budget?: BudgetAsked,
  seconds?: number,
): Promise<Series> {
  const length = budget?.seconds ?? seconds;
  const asked = budget ? { usd: budget.usd, ...(length ? { seconds: length } : {}) } : undefined;
  const startingBudget = asked ? await budgetOfNew(asked, input, direction) : undefined;
  const series = await createSeries(input, direction, startingBudget);
  recordDerived(() => [seriesSaved(series, true)]);
  if (!series.guide) {
    void draftGuide(series.id).catch((e) => console.warn("[series] draft failed:", e.message));
  }
  if (!asked && length === undefined) return series;
  const saved = asked ? budgetOnceDrafted(series.id, asked) : lengthOnceDrafted(series.id, length);
  if (!series.guide && series.guidance) {
    void saved.catch((e) => console.warn("[series] new series settings:", e.message));
    return series;
  }
  await saved;
  return (await getWorkspace()).series.find((s) => s.id === series.id) ?? series;
}

async function budgetOnceDrafted(seriesId: string, { usd, seconds }: BudgetAsked) {
  await draftSettled(seriesId);
  const now = (await getWorkspace()).series.find((s) => s.id === seriesId);
  if (now?.budget?.usd !== usd) return;
  await setBudget(seriesId, usd, seconds);
}

async function lengthOnceDrafted(seriesId: string, seconds: number | undefined) {
  if (seconds === undefined) return;
  await draftSettled(seriesId);
  await saveSeriesChange(seriesId, (current) => ({ guide: lengthEdit(current, seconds) }));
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
    void repickAutoModels(series.id).catch((e) => console.warn("[budget] repick:", e.message));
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
