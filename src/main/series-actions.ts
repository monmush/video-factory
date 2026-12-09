import type { ActivityEvent } from "../shared/activity";
import type { Series, Session } from "../shared/ipc";
import { directionText, seriesTargetSec } from "../shared/series-guide";
import { record, recordDerived } from "./activity";
import { repickBudgetModel } from "./budget";
import * as chat from "./chat/runtime";
import { draftGuide } from "./series-guide";
import {
  changeSeries,
  createSeries,
  createSession,
  type NewSeriesDirection,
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

export async function saveNewSeries(
  input: Parameters<typeof createSeries>[0],
  direction?: NewSeriesDirection,
): Promise<Series> {
  const series = await createSeries(input, direction);
  recordDerived(() => [seriesSaved(series, true)]);
  if (!series.guide) {
    void draftGuide(series.id).catch((e) => console.warn("[series] draft failed:", e.message));
  }
  return series;
}

export async function saveSeriesChange(
  id: string,
  derive: Parameters<typeof changeSeries>[1],
): Promise<Series> {
  let asked: SeriesChange = {};
  const series = await changeSeries(id, async (current, ws) => {
    asked = await derive(current, ws);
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
