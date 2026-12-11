import { busyOrBrieflyDownStatus } from "../shared/net-error";

const NAMESPACES = ["workflows", "comfy"];

export function queueApp(endpoint: string): string {
  const parts = endpoint.split("/");
  const namespaced = NAMESPACES.includes(parts[0] ?? "");
  const [owner, alias] = namespaced ? parts.slice(1, 3) : parts.slice(0, 2);
  return `${namespaced ? `${parts[0]}/` : ""}${owner}/${alias}`;
}

export const requestUrl = (endpoint: string, requestId: string) =>
  `https://queue.fal.run/${queueApp(endpoint)}/requests/${encodeURIComponent(requestId)}`;

export const BILLABLE_UNITS_HEADER = "x-fal-billable-units";

export function billableUnits(headers: Pick<Headers, "get">): number | null {
  const raw = headers.get(BILLABLE_UNITS_HEADER);
  if (raw === null || raw.trim() === "") return null;
  const units = Number(raw);
  return Number.isFinite(units) && units >= 0 ? units : null;
}

export const rejectsTheRequest = (status: number) =>
  status >= 400 && status < 500 && !busyOrBrieflyDownStatus(status);

const said = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);

type QueueStatus = { status?: unknown; error?: unknown; error_type?: unknown } | null;

export function failureInStatus(status: unknown): string | null {
  const s = status as QueueStatus;
  if (s?.status !== "COMPLETED") return null;
  return said(s.error) ?? said(s.error_type);
}

const BRIEF_TROUBLE =
  /^(downstream_service_(unavailable|error)|internal_server_error|internal_error|runner_)/;

const briefTrouble = (errorType: unknown) =>
  typeof errorType === "string" && BRIEF_TROUBLE.test(errorType);

export const failedBrieflyInStatus = (status: unknown) =>
  failureInStatus(status) !== null && briefTrouble((status as QueueStatus)?.error_type);

function errorTypesOfTheRequest(body: unknown): string[] | null {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (!Array.isArray(detail) || detail.length === 0) return null;
  const types = detail.map((item) => (item as { type?: unknown } | null)?.type);
  return types.every((type): type is string => typeof type === "string" && type.length > 0)
    ? types
    : null;
}

export type CancelOutcome = "removed" | "may-complete" | "completed" | "unknown";

const CANCEL_OUTCOME: Record<number, CancelOutcome> = {
  200: "removed",
  202: "may-complete",
};

export function cancelOutcome(status: number, body: unknown): CancelOutcome {
  const known = CANCEL_OUTCOME[status];
  if (known) return known;
  const said = (body as { status?: unknown } | null)?.status;
  return status === 400 && said === "ALREADY_COMPLETED" ? "completed" : "unknown";
}

export const mayStillBeBilled = (outcome: CancelOutcome) => outcome !== "removed";

export function outcomeOnceStarted(queueStatus: unknown): CancelOutcome | null {
  if (queueStatus === "IN_QUEUE") return null;
  if (queueStatus === "IN_PROGRESS") return "may-complete";
  return queueStatus === "COMPLETED" ? "completed" : "unknown";
}

interface ListedPrice {
  endpoint_id?: unknown;
  unit_price?: unknown;
  currency?: unknown;
}

export function unitPriceFrom(answer: unknown, endpoint: string): number | null {
  const prices = (answer as { prices?: unknown } | null)?.prices;
  if (!Array.isArray(prices)) return null;
  const listed = prices.find((p) => (p as ListedPrice | null)?.endpoint_id === endpoint) as
    | ListedPrice
    | undefined;
  const price = listed?.unit_price;
  const usable = typeof price === "number" && Number.isFinite(price) && price > 0;
  return usable && listed?.currency === "USD" ? price : null;
}

export function errorMessage(body: unknown, status: number): string {
  const b = (body ?? {}) as { detail?: unknown; message?: unknown };
  if (typeof b.detail === "string") return b.detail;
  if (typeof b.message === "string") return b.message;
  if (b.detail !== undefined) return JSON.stringify(b.detail);
  return `Lỗi ${status}`;
}

export function withProviderReason(error: unknown): unknown {
  const answer = error as { status?: unknown; body?: unknown } | null;
  if (typeof answer?.status !== "number") return error;
  const status = answer.status;
  return Object.assign(new Error(errorMessage(answer.body, status), { cause: error }), { status });
}

export function requestEndedIn(status: number, body: unknown): { busy: boolean } | null {
  const types = errorTypesOfTheRequest(body);
  if (types) return { busy: types.some(briefTrouble) };
  return rejectsTheRequest(status) ? { busy: false } : null;
}
