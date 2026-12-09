import { randomUUID } from "node:crypto";
import {
  billedUnitsTrusted,
  listUnitPriceUsd,
  type ResultCost,
  resultCost,
} from "../shared/cost/rates";
import { isNetworkError } from "../shared/net-error";
import {
  downloadFailedMessage,
  type RequestKind,
  resultLinkGone,
} from "../shared/request-deadline";
import { SUBMIT_TIMEOUT_MS, type SubmitAttempt, submitOutcome } from "../shared/submit-attempt";
import { refreshMediaBalanceSoon } from "./balances";
import {
  billableUnits,
  type CancelOutcome,
  cancelOutcome,
  failedBrieflyInStatus,
  failureInStatus,
  outcomeOnceStarted,
  requestEndedIn,
  requestUrl,
  unitPriceFrom,
} from "./fal-queue";
import { type PaidQueue, submitPaid } from "./paid-submit";
import { type falClient, getKey } from "./providers";
import { closeSettledAttempt, openAttempt } from "./submit-attempts";
import { logRequestUsageOnce, recordFailed, recordSubmitted } from "./usage";

export type Fal = Awaited<ReturnType<typeof falClient>>;

export type { CancelOutcome } from "./fal-queue";

const RESULT_TIMEOUT_MS = 60_000;
const PRICE_TIMEOUT_MS = 10_000;
const CANCEL_TIMEOUT_MS = 15_000;

async function falKey(): Promise<string> {
  const key = await getKey();
  if (!key) throw new Error("Chưa có mã sản phẩm. Nhập mã trong Cài đặt.");
  return key;
}

const unitPrices = new Map<string, number>();

async function unitPriceUsd(endpoint: string): Promise<number | null> {
  const known = unitPrices.get(endpoint);
  if (known !== undefined) return known;
  try {
    const res = await fetch("https://api.fal.ai/v1/models/pricing/estimate", {
      method: "POST",
      headers: { Authorization: `Key ${await falKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        estimate_type: "unit_price",
        endpoints: { [endpoint]: { unit_quantity: 1 } },
      }),
      signal: AbortSignal.timeout(PRICE_TIMEOUT_MS),
    });
    const price = res.ok ? unitPriceFrom(await res.json()) : null;
    if (price !== null) {
      unitPrices.set(endpoint, price);
      return price;
    }
  } catch (error) {
    console.warn("[fal] unit price lookup:", (error as Error).message);
  }
  return listUnitPriceUsd(endpoint);
}

function errorMessage(body: unknown, status: number): string {
  const b = (body ?? {}) as { detail?: unknown; message?: unknown };
  if (typeof b.detail === "string") return b.detail;
  if (typeof b.message === "string") return b.message;
  if (b.detail !== undefined) return JSON.stringify(b.detail);
  return `Lỗi ${status}`;
}

const FAILED_IN_STATUS = 200;

export class ResultRejected extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly busy = false,
  ) {
    super(message);
  }
}

export async function downloadPaid<T>(download: () => Promise<T>): Promise<T> {
  try {
    return await download();
  } catch (error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && resultLinkGone(status)) {
      throw new ResultRejected(downloadFailedMessage(status), status);
    }
    throw error;
  }
}

async function fetchResult(
  endpoint: string,
  requestId: string,
): Promise<{ data: unknown; billedUnits: number | null }> {
  const res = await fetch(requestUrl(endpoint, requestId), {
    headers: { Authorization: `Key ${await falKey()}`, Accept: "application/json" },
    signal: AbortSignal.timeout(RESULT_TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = errorMessage(body, res.status);
    const ended = requestEndedIn(res.status, body);
    if (ended) throw new ResultRejected(message, res.status, ended.busy);
    throw Object.assign(new Error(message), { status: res.status });
  }
  return { data: await res.json(), billedUnits: billableUnits(res.headers) };
}

async function costOf(
  endpoint: string,
  calculatedUsd: number | null,
  billedUnits: number | null,
): Promise<ResultCost> {
  if (billedUnits === null || !billedUnitsTrusted(endpoint)) {
    return resultCost(calculatedUsd, null, null);
  }
  return resultCost(calculatedUsd, billedUnits, await unitPriceUsd(endpoint));
}

const usageCost = (cost: ResultCost, calculatedIsEstimate: boolean) => ({
  cost: cost.usd,
  ...(cost.billed ? { billedUnits: cost.billedUnits } : {}),
  ...(!cost.billed && calculatedIsEstimate ? { costIsEstimate: true } : {}),
});

export type FalCallLog<T> = {
  purpose: string;
  cost: (data: T) => number | null;
  costIsEstimate?: boolean;
} & Record<string, unknown>;

export type FalCallResult<T> = { data: T; requestId: string; cost: ResultCost };

export async function collectResult<T>(
  fal: Fal,
  endpoint: string,
  requestId: string,
  log: FalCallLog<T>,
): Promise<FalCallResult<T>> {
  const { cost, purpose, costIsEstimate, ...extra } = log;
  const final = await fal.queue.subscribeToStatus(endpoint, { requestId });
  const failure = failureInStatus(final);
  if (failure) {
    await recordFailed({ provider: "fal", requestId });
    throw new ResultRejected(failure, FAILED_IN_STATUS, failedBrieflyInStatus(final));
  }
  const result = await fetchResult(endpoint, requestId);
  const data = result.data as T;
  const charged = await costOf(endpoint, cost(data), result.billedUnits);
  await logRequestUsageOnce({
    provider: "fal",
    endpoint,
    purpose,
    requestId,
    ...usageCost(charged, Boolean(costIsEstimate)),
    ...extra,
  });
  refreshMediaBalanceSoon();
  return { data, requestId, cost: charged };
}

const RESUBMITTING_IS_OUR_DECISION_NOT_FALS = { "X-Fal-No-Retry": "1" };

export class UncertainSubmission extends Error {
  constructor(
    readonly attempt: string,
    options: { cause: unknown },
  ) {
    super((options.cause as Error | undefined)?.message ?? String(options.cause), options);
  }
}

async function postOnce(
  endpoint: string,
  input: Record<string, unknown>,
  key: string,
): Promise<string> {
  const res = await fetch(`https://queue.fal.run/${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${key}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...RESUBMITTING_IS_OUR_DECISION_NOT_FALS,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as { request_id?: unknown } | null;
  if (!res.ok)
    throw Object.assign(new Error(errorMessage(body, res.status)), { status: res.status });
  if (typeof body?.request_id !== "string") {
    throw Object.assign(new Error("Không nhận được mã yêu cầu"), { status: res.status });
  }
  return body.request_id;
}

export async function submitRecorded(unsent: Omit<SubmitAttempt, "at">): Promise<string> {
  const key = await falKey();
  const sender: PaidQueue<Record<string, unknown>> = {
    queue: {
      async submit(endpoint, input) {
        await openAttempt({ ...unsent, at: new Date().toISOString() });
        try {
          return { request_id: await postOnce(endpoint, input, key) };
        } catch (error) {
          if (submitOutcome(error) === "not-sent") {
            await closeSettledAttempt(unsent.attempt);
            throw error;
          }
          throw new UncertainSubmission(unsent.attempt, { cause: error });
        }
      },
    },
  };
  const requestId = await submitPaid(sender, unsent.endpoint, unsent.input);
  try {
    await recordSubmitted({
      provider: "fal",
      ...unsent.record,
      requestId,
      attempt: unsent.attempt,
    });
  } catch (error) {
    throw new UncertainSubmission(unsent.attempt, { cause: error });
  }
  await closeSettledAttempt(unsent.attempt);
  return requestId;
}

export type SubmitLog = { purpose: string; attempt?: string } & Record<string, unknown>;

export async function falSubmit(
  _client: Fal,
  endpoint: string,
  input: Record<string, unknown>,
  log: SubmitLog,
  kind: RequestKind,
): Promise<string> {
  const { attempt, ...record } = log;
  return submitRecorded({
    attempt: attempt ?? randomUUID(),
    kind,
    endpoint,
    input,
    record: { endpoint, ...record },
  });
}

export type FalPoll<T> =
  | { state: "pending"; started: boolean }
  | { state: "done"; data: T; cost: ResultCost }
  | { state: "failed"; message: string; busy?: true };

const failedPoll = (message: string, busy: boolean): FalPoll<never> =>
  busy ? { state: "failed", message, busy } : { state: "failed", message };

export async function falPoll<T>(
  fal: Fal,
  endpoint: string,
  requestId: string,
  log: {
    purpose: string;
    cost: (data: T) => number | null;
    keep?: (data: T) => Promise<void>;
  } & Record<string, unknown>,
): Promise<FalPoll<T>> {
  const status = await fal.queue.status(endpoint, { requestId, logs: false });
  if (status.status !== "COMPLETED") {
    return { state: "pending", started: status.status === "IN_PROGRESS" };
  }
  const failure = failureInStatus(status);
  if (failure) {
    await recordFailed({ provider: "fal", requestId });
    return failedPoll(failure, failedBrieflyInStatus(status));
  }
  let result: Awaited<ReturnType<typeof fetchResult>>;
  try {
    result = await fetchResult(endpoint, requestId);
  } catch (error) {
    if (error instanceof ResultRejected) {
      await recordFailed({ provider: "fal", requestId });
      return failedPoll(error.message, error.busy);
    }
    throw error;
  }
  const data = result.data as T;
  const { cost, purpose, keep, ...extra } = log;
  const charged = await costOf(endpoint, cost(data), result.billedUnits);
  const logCharge = async () => {
    await logRequestUsageOnce({
      provider: "fal",
      endpoint,
      purpose,
      requestId,
      ...usageCost(charged, true),
      ...extra,
    });
    refreshMediaBalanceSoon();
  };
  try {
    await keep?.(data);
  } catch (error) {
    if (!isNetworkError(error)) await logCharge();
    throw error;
  }
  await logCharge();
  return { state: "done", data, cost: charged };
}

export type Canceller = (endpoint: string, requestId: string) => Promise<CancelOutcome>;

async function queueStatus(endpoint: string, requestId: string): Promise<unknown> {
  const res = await fetch(`${requestUrl(endpoint, requestId)}/status`, {
    headers: { Authorization: `Key ${await falKey()}`, Accept: "application/json" },
    signal: AbortSignal.timeout(CANCEL_TIMEOUT_MS),
  });
  return ((await res.json().catch(() => null)) as { status?: unknown } | null)?.status;
}

export async function falCancelUnlessStarted(
  endpoint: string,
  requestId: string,
): Promise<CancelOutcome> {
  let started: CancelOutcome | null;
  try {
    started = outcomeOnceStarted(await queueStatus(endpoint, requestId));
  } catch (error) {
    console.warn("[fal] status before cancel:", (error as Error).message);
    return "unknown";
  }
  return started ?? falCancel(endpoint, requestId);
}

export async function falCancel(endpoint: string, requestId: string): Promise<CancelOutcome> {
  let outcome: CancelOutcome = "unknown";
  try {
    const res = await fetch(`${requestUrl(endpoint, requestId)}/cancel`, {
      method: "PUT",
      headers: { Authorization: `Key ${await falKey()}`, Accept: "application/json" },
      signal: AbortSignal.timeout(CANCEL_TIMEOUT_MS),
    });
    outcome = cancelOutcome(res.status, await res.json().catch(() => null));
  } catch (error) {
    console.warn("[fal] cancel:", (error as Error).message);
  }
  if (outcome === "removed") await recordFailed({ provider: "fal", requestId });
  return outcome;
}
