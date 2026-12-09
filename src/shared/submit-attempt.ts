import { deadlineMs, type RequestKind } from "./request-deadline";

export interface SubmitAttempt {
  attempt: string;
  at: string;
  kind: RequestKind;
  endpoint: string;
  input: Record<string, unknown>;
  record: Record<string, unknown>;
}

export type SubmitOutcome = "not-sent" | "uncertain";

const NO_CONNECTION_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "EAI_FAIL",
  "ECONNREFUSED",
  "ENETUNREACH",
  "ENETDOWN",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const MAX_CAUSE_DEPTH = 6;

const SERVER_TIMED_OUT = 408;

const refusedByTheServer = (status: number) =>
  status >= 400 && status < 500 && status !== SERVER_TIMED_OUT;

export function submitOutcome(error: unknown): SubmitOutcome {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === "object"; depth++) {
    const e = current as { status?: unknown; code?: unknown; errno?: unknown; cause?: unknown };
    if (typeof e.status === "number") {
      return refusedByTheServer(e.status) ? "not-sent" : "uncertain";
    }
    const code = typeof e.code === "string" ? e.code : e.errno;
    if (typeof code === "string" && NO_CONNECTION_CODES.has(code)) return "not-sent";
    current = e.cause;
  }
  return "uncertain";
}

export interface ListedRequest {
  request_id: string;
  endpoint_id: string;
  sent_at: string;
  ended_at: string | null;
  status_code: number | null;
  json_input?: unknown;
}

export type Verdict =
  | { state: "accepted"; requestId: string; sentAt: string }
  | { state: "not-sent" }
  | { state: "wait" };

export const UNCERTAIN_WAIT_MS: Record<RequestKind, number> = {
  still: 5 * 60_000,
  clip: 15 * 60_000,
  voice: 5 * 60_000,
  sound: 5 * 60_000,
  text: 5 * 60_000,
};

export const CLOCK_SLACK_MS = 2 * 60_000;
export const SUBMIT_TIMEOUT_MS = 60_000;
export const ATTEMPT_KEPT_MS = 24 * 60 * 60_000;
const LONGEST_WAIT_MS = Math.max(...Object.values(UNCERTAIN_WAIT_MS));
const CANCEL_AND_LISTING_SLACK_MS = 15 * 60_000;

export function listingWindow(a: SubmitAttempt): { start: string; end: string } {
  const at = Date.parse(a.at);
  return {
    start: new Date(at - CLOCK_SLACK_MS).toISOString(),
    end: new Date(at + deadlineMs(a.kind) + CANCEL_AND_LISTING_SLACK_MS).toISOString(),
  };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every((k) =>
    deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

export function sameInput(sent: Record<string, unknown>, listed: unknown): boolean {
  if (typeof listed !== "object" || listed === null) return false;
  const theirs = listed as Record<string, unknown>;
  return Object.entries(sent).every(
    ([k, v]) => v === undefined || (k in theirs && deepEqual(v, theirs[k])),
  );
}

export function listedMatch(
  a: SubmitAttempt,
  listed: readonly ListedRequest[],
  knownIds: ReadonlySet<string>,
): ListedRequest | null {
  const at = Date.parse(a.at);
  const earliest = at - CLOCK_SLACK_MS;
  const latest = at + SUBMIT_TIMEOUT_MS + CLOCK_SLACK_MS;
  const sentInTime = (r: ListedRequest) => {
    const sent = Date.parse(r.sent_at);
    return sent >= earliest && sent <= latest;
  };
  const matches = listed.filter(
    (r) =>
      r.endpoint_id === a.endpoint &&
      sentInTime(r) &&
      !knownIds.has(r.request_id) &&
      sameInput(a.input, r.json_input),
  );
  return matches.reduce<ListedRequest | null>(
    (first, r) => (!first || Date.parse(r.sent_at) < Date.parse(first.sent_at) ? r : first),
    null,
  );
}

export function verdictOf(
  a: SubmitAttempt,
  listed: readonly ListedRequest[],
  knownIds: ReadonlySet<string>,
  nowMs: number,
  complete: boolean,
): Verdict {
  const match = listedMatch(a, listed, knownIds);
  if (match) return { state: "accepted", requestId: match.request_id, sentAt: match.sent_at };
  return complete && nowMs - Date.parse(a.at) >= UNCERTAIN_WAIT_MS[a.kind]
    ? { state: "not-sent" }
    : { state: "wait" };
}

export const unreadableAttemptVerdict = (fileAgeMs: number): Verdict =>
  fileAgeMs >= LONGEST_WAIT_MS ? { state: "not-sent" } : { state: "wait" };

export const attemptRemovable = (
  referenced: ReadonlySet<string>,
  id: string,
  fileAgeMs: number,
): boolean => !referenced.has(id) && fileAgeMs > ATTEMPT_KEPT_MS;
