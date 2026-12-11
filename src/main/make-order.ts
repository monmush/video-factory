import { boardOrder } from "../shared/board";
import { madeBefore, type OrderPrice, orderPrice, pricingOf } from "../shared/cost/before-staging";
import { seriesPickedModels } from "../shared/cost/budget";
import { waitsForBudgetChoice } from "../shared/cost/budget-batch";
import { priceBeforeStagingUsd } from "../shared/cost/director-limits";
import { costToFinishUsd, unknownPriceSteps } from "../shared/cost/estimate";
import { videoUntouched } from "../shared/edit-in-place";
import { isSpeakerUnseen } from "../shared/formats";
import type { Asset, OrderQuote, Script, Session } from "../shared/ipc";
import {
  type LeftOut,
  nextInOrder,
  type OrderScript,
  type OrderStart,
  orderOpen,
  outsideOpenOrder,
  type Reserved,
  recorded,
  stoppedByHand,
  stoppedOrder,
  toStageAgain,
  unsettledIds,
  unusedUsd,
  type VideoOrder,
} from "../shared/make-order";
import { resolvedModels } from "../shared/models";
import { makingVideo } from "../shared/paid-work";
import { committedIds, finishedScripts, readyCheck, type ScriptCheck } from "../shared/ready-check";
import { seriesTargetSec } from "../shared/series-guide";
import { placeNeededButGone, type SeriesPlaces, seriesPlaces } from "../shared/series-place";
import { stageable, stagingStatus } from "../shared/staging-status";
import { followSeriesModels, type VideoJob } from "../shared/video-job";
import { spendGuard } from "./agent/agent-spending";
import { asOutsideWork, asOwnerWork } from "./agent/outside-work";
import * as board from "./board";
import { commitBeforeStaging } from "./commit-videos";
import { assertRoomFor } from "./disk-space";
import { changeOrder, getWorkspace } from "./store";
import * as video from "./video/runner";

export const ORDER_OPEN = "Đang tạo một lượt video trong phiên này";
export const PRICE_CHANGED = "Giá đã đổi, xem giá mới rồi giữ lại";
const NOTHING_TO_MAKE = "Không còn kịch bản nào để tạo video";
const SHOWN_PRICE_ROUNDING_USD = 0.005;

export interface OrderPlan {
  session: Session;
  ordered: Script[];
  toMake: Script[];
  blocked: ScriptCheck[];
  unpriced: Script[];
  overBudget: Script[];
  price: OrderPrice;
}

export async function planOrder(
  sessionId: string,
  scriptIds: readonly string[],
): Promise<OrderPlan> {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const { scripts } = await board.getBoard(sessionId);
  const committed = committedIds(session, scripts);
  const candidates = finishedScripts(scripts).filter(
    (s) =>
      stageable(s) && !committed.includes(s.id) && (!scriptIds.length || scriptIds.includes(s.id)),
  );
  const targetSec = seriesTargetSec(series ?? {});
  const check = readyCheck(
    scripts,
    candidates.map((s) => s.id),
    ws.assets,
    { placeIds: series?.environmentIds ?? [], seriesTargetSec: targetSec, format: series?.format },
  );
  const picked = series ? seriesPickedModels(series) : undefined;
  const follow = (job: VideoJob) => followSeriesModels(job, picked);
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, follow(j)]));
  const made = madeBefore(
    series ? (await video.jobsInSeries(series.id)).map(follow) : [],
    await video.allJobs(),
  );
  const waits = (s: Script) =>
    waitsForBudgetChoice(jobs.get(s.id), series?.budget?.usd, made.rates);
  const makeable = check.toMake.map((c) => c.script).filter((s) => !waits(s));
  const pricing = pricingOf(resolvedModels(picked), made, !isSpeakerUnseen(series?.format));
  const price = orderPrice({
    scripts: makeable,
    jobOf: (id) => jobs.get(id),
    usdOfSeconds: (sec) => priceBeforeStagingUsd(pricing, sec, series?.budget?.usd),
    seriesTargetSec: targetSec,
    places: seriesPlaces(series, ws.assets),
    rates: made.rates,
  });
  return {
    session,
    ordered: boardOrder(scripts),
    toMake: makeable.filter((s) => !price.unpriced.includes(s.id)),
    blocked: check.blocked,
    unpriced: makeable.filter((s) => price.unpriced.includes(s.id)),
    overBudget: check.toMake.map((c) => c.script).filter(waits),
    price,
  };
}

export async function orderQuote(sessionId: string, scriptIds: string[]): Promise<OrderQuote> {
  const { toMake, price, overBudget } = await planOrder(sessionId, scriptIds);
  return {
    scriptIds: toMake.map((s) => s.id),
    maxUsd: price.maxUsd,
    exact: price.exact,
    overBudget: overBudget.length,
  };
}

const queues = new Map<string, Promise<unknown>>();

function oneAtATimeIn<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(sessionId) ?? Promise.resolve()).then(work, work);
  queues.set(
    sessionId,
    next.catch(() => undefined),
  );
  return next;
}

const waiting = new Map<string, number>();

export const videosWaitingInOrders = () => [...waiting.values()].reduce((n, c) => n + c, 0);

function noteOrder(sessionId: string, order: VideoOrder | undefined) {
  const open = orderOpen(order) ? unsettledIds(order) : [];
  if (open.length) waiting.set(sessionId, open.length);
  else waiting.delete(sessionId);
  video.noteOrdered(sessionId, open);
}

function giveBack(order: VideoOrder) {
  if (!order.reserved) return;
  void spendGuard()
    .limit.release(order.reserved, unusedUsd(order))
    .catch((error) => console.error("[order] could not give back unspent agent money", error));
}

const nowIso = () => new Date().toISOString();

async function openOrderOf(sessionId: string): Promise<VideoOrder | undefined> {
  const session = (await getWorkspace()).sessions.find((s) => s.id === sessionId);
  return orderOpen(session?.order) ? session.order : undefined;
}

export async function assertNoOpenOrder(sessionId: string): Promise<void> {
  if (await openOrderOf(sessionId)) throw new Error(ORDER_OPEN);
}

async function askToStage(sessionId: string, order: VideoOrder, scriptIds: string[]) {
  const ask = () => video.askToStage(sessionId, scriptIds);
  try {
    await (order.outside ? asOutsideWork(ask) : asOwnerWork(ask));
  } catch (error) {
    console.warn("[order] could not ask for staging:", (error as Error).message);
  }
}

export interface OrderedFrom {
  outside?: boolean;
  reserved?: Reserved;
  askingTurn?: string;
}

export function orderVideos(
  sessionId: string,
  scriptIds: string[],
  shownMaxUsd: number,
  from: OrderedFrom = {},
): Promise<OrderPlan> {
  return oneAtATimeIn(sessionId, async () => {
    await assertNoOpenOrder(sessionId);
    await video.assertHasPlace(sessionId);
    const plan = await planOrder(sessionId, scriptIds);
    if (!plan.toMake.length) throw new Error(NOTHING_TO_MAKE);
    if (plan.price.maxUsd > shownMaxUsd + SHOWN_PRICE_ROUNDING_USD) throw new Error(PRICE_CHANGED);
    await assertRoomFor(plan.toMake.length);
    const ids = plan.toMake.map((s) => s.id);
    const order: VideoOrder = {
      scriptIds: ids,
      maxUsd: plan.price.maxUsd,
      at: nowIso(),
      ...(from.outside ? { outside: true as const } : {}),
      ...(from.reserved ? { reserved: from.reserved } : {}),
      started: [],
      leftOut: [],
    };
    await changeOrder(sessionId, () => order);
    try {
      await commitBeforeStaging(sessionId, ids, from.askingTurn);
    } catch (error) {
      await changeOrder(sessionId, (current) => (current?.at === order.at ? undefined : current));
      throw error;
    }
    noteOrder(sessionId, order);
    console.log(`[order] ${ids.length} video(s) ordered, at most $${order.maxUsd.toFixed(2)}`);
    await askToStage(sessionId, order, ids);
    void advanceOrder(sessionId);
    return plan;
  });
}

interface OrderSurroundings {
  budgetUsd: number | undefined;
  scripts: readonly Script[];
  jobs: ReadonlyMap<string, VideoJob>;
  places: SeriesPlaces;
  assets: readonly Asset[];
}

function stateOf(
  sessionId: string,
  { budgetUsd, scripts, jobs, places, assets }: OrderSurroundings,
): (scriptId: string) => OrderScript {
  const rates = video.clipRatesNow();
  return (scriptId) => {
    const script = scripts.find((s) => s.id === scriptId && !s.deletedAt);
    if (!script) return { kind: "gone" };
    const job = jobs.get(scriptId);
    if (job && !videoUntouched(job)) return { kind: "started", usd: job.firstPass?.usd ?? 0 };
    const status = stagingStatus(job, script, places);
    if (status === "failed") return { kind: "failed" };
    if (status === "ready" && job) {
      if (placeNeededButGone(job, assets)) return { kind: "placeGone" };
      if (waitsForBudgetChoice(job, budgetUsd, rates)) return { kind: "overBudget" };
      return unknownPriceSteps(job) > 0
        ? { kind: "unpriced" }
        : { kind: "staged", usd: costToFinishUsd(job, rates) ?? 0 };
    }
    return status === "staging" || video.stagingInFlight(sessionId, scriptId)
      ? { kind: "staging" }
      : { kind: "unstaged" };
  };
}

async function statesNow(sessionId: string) {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  const { scripts } = await board.getBoard(sessionId);
  const jobs = new Map(
    (await video.jobsFor(sessionId)).map((j) => [
      j.scriptId,
      followSeriesModels(j, series ? seriesPickedModels(series) : undefined),
    ]),
  );
  return stateOf(sessionId, {
    budgetUsd: series?.budget?.usd,
    scripts,
    jobs,
    places: seriesPlaces(series, ws.assets),
    assets: ws.assets,
  });
}

async function startInOrder(sessionId: string, scriptIds: string[]): Promise<Map<string, number>> {
  try {
    await video.runAll(sessionId, scriptIds);
  } catch (error) {
    console.warn("[order] some videos did not start:", (error as Error).message);
  }
  const begun = new Map<string, number>();
  for (const id of scriptIds) {
    const job = await video.jobFor(sessionId, id);
    if (job && !videoUntouched(job)) begun.set(id, job.firstPass?.usd ?? 0);
  }
  return begun;
}

async function saveStep(sessionId: string, order: VideoOrder, next: VideoOrder) {
  const saved = await changeOrder(sessionId, (current) =>
    current?.at === order.at && !current.endedAt ? next : current,
  );
  noteOrder(sessionId, saved);
  if (saved !== next || !next.endedAt) return;
  giveBack(next);
  await dropEndedOrder(sessionId);
}

async function advance(sessionId: string): Promise<void> {
  const order = await openOrderOf(sessionId);
  if (!order) return;
  let states = await statesNow(sessionId);
  const again = toStageAgain(order, states);
  if (again.length) {
    await askToStage(sessionId, order, again);
    states = await statesNow(sessionId);
  }
  const step = nextInOrder(order, states);
  if (!step.start.length && !step.seen.length && !step.leftOut.length) return;
  const begun = await startInOrder(
    sessionId,
    step.start.map((s) => s.scriptId),
  );
  const started: OrderStart[] = step.start.flatMap((s) => {
    const usd = begun.get(s.scriptId);
    return usd === undefined ? [] : [{ scriptId: s.scriptId, usd }];
  });
  const refused: LeftOut[] = step.start
    .filter((s) => !begun.has(s.scriptId))
    .map((s) => ({ scriptId: s.scriptId, why: "refused" }));
  await saveStep(
    sessionId,
    order,
    recorded(order, [...step.seen, ...started], [...step.leftOut, ...refused], nowIso()),
  );
}

export function advanceOrder(sessionId: string): Promise<void> {
  return oneAtATimeIn(sessionId, () => asOwnerWork(() => advance(sessionId))).catch((error) =>
    console.error("[order] could not go on with the order", error),
  );
}

export function stagingStoppedByHand(sessionId: string, scriptId: string): Promise<void> {
  return oneAtATimeIn(sessionId, async () => {
    const order = await openOrderOf(sessionId);
    if (!order) return;
    const next = stoppedByHand(order, scriptId, nowIso());
    if (next !== order) await saveStep(sessionId, order, next);
  });
}

export async function makeAllOutsideOrder(sessionId: string): Promise<null> {
  const { session } = await board.findSession(sessionId);
  const { scripts } = await board.getBoard(sessionId);
  return video.runAll(sessionId, outsideOpenOrder(committedIds(session, scripts), session.order));
}

export function stopOrder(sessionId: string): Promise<void> {
  return oneAtATimeIn(sessionId, async () => {
    const order = await openOrderOf(sessionId);
    if (!order) return;
    const stopped = stoppedOrder(order, nowIso());
    await changeOrder(sessionId, (current) => (current?.at === order.at ? stopped : current));
    noteOrder(sessionId, stopped);
    await Promise.all(unsettledIds(order).map((id) => video.stopStaging(sessionId, id)));
    giveBack(stopped);
  });
}

async function dropEndedOrder(sessionId: string): Promise<void> {
  const session = (await getWorkspace()).sessions.find((s) => s.id === sessionId);
  const order = session?.order;
  if (!order?.endedAt) return;
  const jobs = await video.jobsFor(sessionId);
  if (jobs.some((j) => order.scriptIds.includes(j.scriptId) && makingVideo(j))) return;
  await changeOrder(sessionId, (current) => (current?.at === order.at ? undefined : current));
}

function dropWhenSettled(sessionId: string) {
  void oneAtATimeIn(sessionId, () => dropEndedOrder(sessionId)).catch((error) =>
    console.error("[order] could not put away an ended order", error),
  );
}

export async function startOrders(): Promise<void> {
  video.onStagingSettled((sessionId) => void advanceOrder(sessionId));
  video.onBatchSettled(dropWhenSettled);
  const sessions = (await getWorkspace()).sessions;
  for (const session of sessions.filter((s) => s.order?.endedAt)) dropWhenSettled(session.id);
  const open = sessions.filter((s) => orderOpen(s.order));
  if (open.length) console.log(`[order] going on with ${open.length} open order(s)`);
  for (const session of open) {
    noteOrder(session.id, session.order);
    await advanceOrder(session.id);
  }
}
