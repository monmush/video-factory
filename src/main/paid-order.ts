import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { ResultCost } from "../shared/cost/rates";
import {
  afterFailedDelivery,
  orderMove,
  orderOutdated,
  type PaidOrder,
} from "../shared/paid-order";
import type { RequestKind } from "../shared/request-deadline";
import {
  collectResult,
  type Fal,
  type FalCallLog,
  ResultRejected,
  submitRecorded,
  UncertainSubmission,
} from "./fal";
import { duringBlockingPaidCall } from "./paid-calls";
import { dataFile, writeJsonAtomic } from "./paths";
import { attemptVerdict } from "./submit-attempts";

const ORDERS = "orders.json";
const FIND_OUT_EVERY_MS = 20_000;

type Orders = Record<string, PaidOrder>;

async function readOrders(): Promise<Orders> {
  try {
    return JSON.parse(await readFile(dataFile(ORDERS), "utf8")) as Orders;
  } catch {
    return {};
  }
}

let writing: Promise<unknown> = Promise.resolve();

function changeOrders(change: (orders: Orders) => Orders): Promise<void> {
  const run = writing.then(async () => {
    const nowMs = Date.now();
    const kept = Object.entries(change(await readOrders())).filter(
      ([, order]) => !orderOutdated(order, nowMs),
    );
    await writeJsonAtomic(dataFile(ORDERS), Object.fromEntries(kept));
  });
  writing = run.catch(() => undefined);
  return run;
}

const saveOrder = (identity: string, order: PaidOrder) =>
  changeOrders((orders) => ({ ...orders, [identity]: order }));

const forgetOrder = (identity: string) =>
  changeOrders((orders) => {
    const { [identity]: _, ...rest } = orders;
    return rest;
  });

export const orderIdentity = (...parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

export const fileHash = async (path: string) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

export interface OrderSpec<T> {
  identity: string;
  kind: RequestKind;
  request: () => Promise<{ endpoint: string; input: Record<string, unknown> }>;
  log: FalCallLog<T>;
}

export interface Paid<T> {
  data: T;
  cost: ResultCost;
  requestId: string;
}

const running = new Map<string, Promise<unknown>>();

export function orderPaid<T, R>(
  fal: Fal,
  spec: OrderSpec<T>,
  deliver: (paid: Paid<T>) => Promise<R>,
): Promise<R> {
  const shared = running.get(spec.identity);
  if (shared) return shared as Promise<R>;
  const work = duringBlockingPaidCall(() => fulfil(fal, spec, deliver)).finally(() =>
    running.delete(spec.identity),
  );
  running.set(spec.identity, work);
  return work;
}

async function fulfil<T, R>(
  fal: Fal,
  spec: OrderSpec<T>,
  deliver: (paid: Paid<T>) => Promise<R>,
): Promise<R> {
  let order: PaidOrder | undefined = (await readOrders())[spec.identity];
  for (;;) {
    const move = orderMove(order, Date.now());
    if (move === "send") order = await send(spec);
    else if (move === "find-out") order = await findOut(spec.identity, order as PaidOrder);
    else if (move === "collect") order = await collect(fal, spec, order as PaidOrder);
    else return deliverOrder(spec.identity, order as PaidOrder, deliver);
  }
}

async function send<T>(spec: OrderSpec<T>): Promise<PaidOrder> {
  const at = new Date().toISOString();
  const attempt = randomUUID();
  const placed: PaidOrder = { at, kind: spec.kind, attempt, failedDeliveries: 0 };
  await saveOrder(spec.identity, placed);
  const { cost: _, costIsEstimate: __, ...record } = spec.log;
  try {
    const { endpoint, input } = await spec.request();
    await saveOrder(spec.identity, { ...placed, endpoint });
    const requestId = await submitRecorded({
      attempt,
      at,
      kind: spec.kind,
      endpoint,
      input,
      record: { endpoint, ...record },
    });
    const sent = { ...placed, endpoint, requestId };
    await saveOrder(spec.identity, sent);
    return sent;
  } catch (error) {
    if (!(error instanceof UncertainSubmission)) await forgetOrder(spec.identity);
    throw error;
  }
}

async function findOut(identity: string, order: PaidOrder): Promise<PaidOrder | undefined> {
  const attempt = order.attempt as string;
  for (;;) {
    const verdict = await attemptVerdict(attempt);
    if (verdict.state === "not-sent") return undefined;
    if (verdict.state === "accepted") {
      const found = {
        ...order,
        requestId: verdict.record.requestId,
        endpoint: verdict.record.endpoint ?? order.endpoint,
      };
      await saveOrder(identity, found);
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, FIND_OUT_EVERY_MS));
  }
}

async function collect<T>(fal: Fal, spec: OrderSpec<T>, order: PaidOrder): Promise<PaidOrder> {
  try {
    const { data, cost } = await collectResult(
      fal,
      order.endpoint as string,
      order.requestId as string,
      spec.log,
    );
    const collected = { ...order, result: { data, cost } };
    await saveOrder(spec.identity, collected);
    return collected;
  } catch (error) {
    if (error instanceof ResultRejected) await forgetOrder(spec.identity);
    throw error;
  }
}

async function deliverOrder<T, R>(
  identity: string,
  order: PaidOrder,
  deliver: (paid: Paid<T>) => Promise<R>,
): Promise<R> {
  const result = order.result as { data: T; cost: ResultCost };
  let delivered: R;
  try {
    delivered = await deliver({ ...result, requestId: order.requestId as string });
  } catch (error) {
    const kept = error instanceof ResultRejected ? null : afterFailedDelivery(order);
    if (kept) await saveOrder(identity, kept);
    else await forgetOrder(identity);
    throw error;
  }
  await forgetOrder(identity);
  return delivered;
}
