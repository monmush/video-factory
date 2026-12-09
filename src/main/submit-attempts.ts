import { readdir, readFile, rm, stat } from "node:fs/promises";
import type { RequestRecord } from "../shared/request-reconcile";
import {
  attemptRemovable,
  type ListedRequest,
  listingWindow,
  type SubmitAttempt,
  unreadableAttemptVerdict,
  type Verdict,
  verdictOf,
} from "../shared/submit-attempt";
import { dataFile, writeJsonAtomic } from "./paths";
import { getKey } from "./providers";
import { childPath } from "./safe-path";
import { falRequestRecords, recordSubmitted } from "./usage";

const ATTEMPTS = "attempts";
const SUFFIX = ".json";

const attemptsDir = () => dataFile(ATTEMPTS);
const attemptFile = (id: string) => childPath(attemptsDir(), `${id}${SUFFIX}`);

export async function openAttempt(attempt: SubmitAttempt): Promise<void> {
  await writeJsonAtomic(attemptFile(attempt.attempt), attempt);
}

export async function closeAttempt(id: string): Promise<void> {
  await rm(attemptFile(id), { force: true });
}

export async function closeSettledAttempt(id: string): Promise<void> {
  try {
    await closeAttempt(id);
  } catch (error) {
    console.warn(`[fal] attempt ${id} is settled but its file stays:`, error);
  }
}

const missing = (error: unknown) => (error as { code?: unknown }).code === "ENOENT";

async function readAttempt(id: string): Promise<SubmitAttempt | null> {
  let text: string;
  try {
    text = await readFile(attemptFile(id), "utf8");
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
  return JSON.parse(text) as SubmitAttempt;
}

async function attemptFileAgeMs(id: string, nowMs: number): Promise<number | null> {
  try {
    return nowMs - (await stat(attemptFile(id))).mtimeMs;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

export async function openAttemptIds(): Promise<Set<string>> {
  let names: string[];
  try {
    names = await readdir(attemptsDir());
  } catch (error) {
    if (missing(error)) return new Set();
    throw error;
  }
  return new Set(names.filter((n) => n.endsWith(SUFFIX)).map((n) => n.slice(0, -SUFFIX.length)));
}

export async function removeUnreferencedAttempts(
  referenced: ReadonlySet<string>,
  nowMs: number,
): Promise<void> {
  for (const id of await openAttemptIds()) {
    const age = await attemptFileAgeMs(id, nowMs);
    if (age !== null && attemptRemovable(referenced, id, age)) await closeAttempt(id);
  }
}

const LIST_URL = "https://api.fal.ai/v1/models/requests/by-endpoint";
const LIST_TIMEOUT_MS = 20_000;
const MAX_LIST_PAGES = 50;
const PAGE_SIZE = "100";

let listRefusalLogged = false;
const CANNOT_LOOK = new Set([400, 401, 403, 404]);

interface ListPage {
  items?: ListedRequest[];
  next_cursor?: string | null;
}

async function listPage(
  endpoint: string,
  window: { start: string; end: string },
  key: string,
  cursor: string | null,
): Promise<ListPage | null> {
  const url = new URL(LIST_URL);
  url.search = new URLSearchParams({
    endpoint_id: endpoint,
    start: window.start,
    end: window.end,
    expand: "payloads",
    limit: PAGE_SIZE,
    ...(cursor ? { cursor } : {}),
  }).toString();
  const res = await fetch(url, {
    headers: { Authorization: `Key ${key}`, Accept: "application/json" },
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  if (CANNOT_LOOK.has(res.status)) {
    if (!listRefusalLogged) console.warn(`[fal] requests cannot be listed here (${res.status})`);
    listRefusalLogged = true;
    return null;
  }
  if (!res.ok) throw Object.assign(new Error(`Lỗi ${res.status}`), { status: res.status });
  return (await res.json()) as ListPage;
}

export interface Listing {
  listed: ListedRequest[];
  complete: boolean;
}

export async function listRequests(
  endpoint: string,
  window: { start: string; end: string },
): Promise<Listing> {
  const key = await getKey();
  if (!key) return { listed: [], complete: true };
  const listed: ListedRequest[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const answer = await listPage(endpoint, window, key, cursor);
    if (!answer) return { listed, complete: true };
    listed.push(...(answer.items ?? []));
    cursor = answer.next_cursor ?? null;
    if (!cursor) return { listed, complete: true };
  }
  return { listed, complete: false };
}

export type AttemptVerdict =
  | { state: "accepted"; record: RequestRecord }
  | Exclude<Verdict, { state: "accepted" }>;

const recordOfAttempt = (records: readonly RequestRecord[], id: string) =>
  records.find((r) => r.attempt === id && !r.failed);

let verdicts: Promise<unknown> = Promise.resolve();

export function attemptVerdict(id: string): Promise<AttemptVerdict> {
  const next = verdicts.then(
    () => verdictNow(id),
    () => verdictNow(id),
  );
  verdicts = next.catch(() => undefined);
  return next;
}

async function verdictNow(id: string): Promise<AttemptVerdict> {
  const records = await falRequestRecords();
  const written = recordOfAttempt(records, id);
  if (written) {
    await closeSettledAttempt(id);
    return { state: "accepted", record: written };
  }
  const attempt = await readAttempt(id).catch((error: unknown) => {
    console.warn(`[fal] attempt ${id} cannot be read`, error);
    return "unreadable" as const;
  });
  if (!attempt) return { state: "not-sent" };
  if (attempt === "unreadable") return unreadableVerdict(id);
  const { listed, complete } = await listRequests(attempt.endpoint, listingWindow(attempt));
  const known = new Set(records.map((r) => r.requestId));
  const verdict = verdictOf(attempt, listed, known, Date.now(), complete);
  if (verdict.state === "wait") return verdict;
  if (verdict.state === "not-sent") {
    await closeSettledAttempt(id);
    return verdict;
  }
  const record = {
    provider: "fal",
    ...attempt.record,
    requestId: verdict.requestId,
    attempt: id,
    at: verdict.sentAt,
    recovered: true,
  };
  await recordSubmitted(record);
  await closeSettledAttempt(id);
  return { state: "accepted", record: record as RequestRecord };
}

async function unreadableVerdict(id: string): Promise<AttemptVerdict> {
  const age = await attemptFileAgeMs(id, Date.now());
  if (age === null) return { state: "not-sent" };
  const verdict = unreadableAttemptVerdict(age);
  if (verdict.state === "not-sent") await closeSettledAttempt(id);
  return verdict as AttemptVerdict;
}
