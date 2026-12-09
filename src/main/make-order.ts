import { boardOrder } from "../shared/board";
import { type OrderPrice, orderPrice } from "../shared/cost/before-staging";
import { costToFinishUsd } from "../shared/cost/estimate";
import { videoUntouched } from "../shared/edit-in-place";
import type { OrderQuote, Script, Session } from "../shared/ipc";
import {
  type LeftOut,
  nextInOrder,
  type OrderScript,
  orderOpen,
  type Reserved,
  recorded,
  stoppedOrder,
  unsettledIds,
  unusedUsd,
  type VideoOrder,
} from "../shared/make-order";
import { resolvedModels } from "../shared/models";
import { committedIds, finishedScripts, readyCheck, type ScriptCheck } from "../shared/ready-check";
import { seriesTargetSec } from "../shared/series-guide";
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
  const toMake = check.toMake.map((c) => c.script);
  const follow = (job: VideoJob) => followSeriesModels(job, series?.models);
  const jobs = new Map((await video.jobsFor(sessionId)).map((j) => [j.scriptId, follow(j)]));
  const price = orderPrice({
    scripts: toMake,
    jobOf: (id) => jobs.get(id),
    models: resolvedModels(series?.models),
    seriesTargetSec: targetSec,
    seriesJobs: series ? (await video.jobsInSeries(series.id)).map(follow) : [],
  });
  return { session, ordered: boardOrder(scripts), toMake, blocked: check.blocked, price };
}

export async function orderQuote(sessionId: string, scriptIds: string[]): Promise<OrderQuote> {
  const { toMake, price } = await planOrder(sessionId, scriptIds);
  return { scriptIds: toMake.map((s) => s.id), maxUsd: price.maxUsd, exact: price.exact };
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

function askToStage(sessionId: string, order: VideoOrder, scriptIds: string[]) {
  const ask = () => video.askToStage(sessionId, scriptIds);
  return order.outside ? asOutsideWork(ask) : asOwnerWork(ask);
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
    if (await openOrderOf(sessionId)) throw new Error(ORDER_OPEN);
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

function stateOf(
  scripts: readonly Script[],
  jobs: ReadonlyMap<string, VideoJob>,
): (scriptId: string) => OrderScript {
  return (scriptId) => {
    const script = scripts.find((s) => s.id === scriptId && !s.deletedAt);
    if (!script) return { kind: "gone" };
    const job = jobs.get(scriptId);
    if (job && !videoUntouched(job)) return { kind: "started", usd: job.firstPass?.usd ?? 0 };
    const status = stagingStatus(job, script);
    if (status === "failed") return { kind: "failed" };
    if (status === "ready" && job) return { kind: "staged", usd: costToFinishUsd(job) ?? 0 };
    return { kind: "waiting" };
  };
}

async function jobsNow(sessionId: string, seriesId: string): Promise<Map<string, VideoJob>> {
  const models = (await getWorkspace()).series.find((s) => s.id === seriesId)?.models;
  return new Map(
    (await video.jobsFor(sessionId)).map((j) => [j.scriptId, followSeriesModels(j, models)]),
  );
}

async function startInOrder(sessionId: string, scriptIds: string[]): Promise<Set<string>> {
  try {
    await video.runAll(sessionId, scriptIds);
  } catch (error) {
    console.warn("[order] some videos did not start:", (error as Error).message);
  }
  const begun = new Set<string>();
  for (const id of scriptIds) {
    const job = await video.jobFor(sessionId, id);
    if (job && !videoUntouched(job)) begun.add(id);
  }
  return begun;
}

async function advance(sessionId: string): Promise<void> {
  const order = await openOrderOf(sessionId);
  if (!order) return;
  const { session } = await board.findSession(sessionId);
  const { scripts } = await board.getBoard(sessionId);
  const step = nextInOrder(order, stateOf(scripts, await jobsNow(sessionId, session.seriesId)));
  if (!step.start.length && !step.seen.length && !step.leftOut.length) return;
  const begun = await startInOrder(
    sessionId,
    step.start.map((s) => s.scriptId),
  );
  const refused: LeftOut[] = step.start
    .filter((s) => !begun.has(s.scriptId))
    .map((s) => ({ scriptId: s.scriptId, why: "refused" }));
  const next = recorded(
    order,
    [...step.seen, ...step.start.filter((s) => begun.has(s.scriptId))],
    [...step.leftOut, ...refused],
    nowIso(),
  );
  const saved = await changeOrder(sessionId, (current) =>
    current?.at === order.at && !current.endedAt ? next : current,
  );
  noteOrder(sessionId, saved);
  if (saved === next && next.endedAt) giveBack(next);
}

export function advanceOrder(sessionId: string): Promise<void> {
  return oneAtATimeIn(sessionId, () => asOwnerWork(() => advance(sessionId))).catch((error) =>
    console.error("[order] could not go on with the order", error),
  );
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

async function stagingLost(sessionId: string, scriptIds: string[]): Promise<string[]> {
  const lost: string[] = [];
  for (const id of scriptIds) {
    const { status } = await video.stagingOf(sessionId, id);
    if (status === "none" || status === "outdated") lost.push(id);
  }
  return lost;
}

async function resume(session: Session & { order: VideoOrder }) {
  noteOrder(session.id, session.order);
  try {
    const lost = await stagingLost(session.id, unsettledIds(session.order));
    await askToStage(session.id, session.order, lost);
  } catch (error) {
    console.warn("[order] could not stage again:", (error as Error).message);
  }
  await advanceOrder(session.id);
}

export async function startOrders(): Promise<void> {
  video.onStagingSettled((sessionId) => void advanceOrder(sessionId));
  const open = (await getWorkspace()).sessions.filter((s): s is Session & { order: VideoOrder } =>
    orderOpen(s.order),
  );
  if (open.length) console.log(`[order] going on with ${open.length} open order(s)`);
  for (const session of open) await resume(session);
}
