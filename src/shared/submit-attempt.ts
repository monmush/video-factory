import type { RequestKind } from "./request-deadline";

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

const refusedByTheServer = (status: number) => status >= 400 && status < 500;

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
