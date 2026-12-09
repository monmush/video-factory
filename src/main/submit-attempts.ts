import { readdir, readFile, rm } from "node:fs/promises";
import type { RequestRecord } from "../shared/request-reconcile";
import {
  type ListedRequest,
  listingWindow,
  type SubmitAttempt,
  type Verdict,
  verdictOf,
} from "../shared/submit-attempt";
import { dataFile, writeJsonAtomic } from "./paths";
import { getKey } from "./providers";
import { childPath } from "./safe-path";
import { falRequestRecords, recordSubmitted } from "./usage";

const ATTEMPTS = "attempts";
const ATTEMPT_KEPT_MS = 24 * 60 * 60_000;
const SUFFIX = ".json";

const attemptsDir = () => dataFile(ATTEMPTS);
const attemptFile = (id: string) => childPath(attemptsDir(), `${id}${SUFFIX}`);

export async function openAttempt(attempt: SubmitAttempt): Promise<void> {
  await writeJsonAtomic(attemptFile(attempt.attempt), attempt);
}

export async function closeAttempt(id: string): Promise<void> {
  await rm(attemptFile(id), { force: true });
}

export async function readAttempt(id: string): Promise<SubmitAttempt | null> {
  try {
    return JSON.parse(await readFile(attemptFile(id), "utf8")) as SubmitAttempt;
  } catch {
    return null;
  }
}

export async function openAttemptIds(): Promise<Set<string>> {
  const names = await readdir(attemptsDir()).catch(() => [] as string[]);
  return new Set(names.filter((n) => n.endsWith(SUFFIX)).map((n) => n.slice(0, -SUFFIX.length)));
}

export async function removeOldAttempts(nowMs: number): Promise<void> {
  for (const id of await openAttemptIds()) {
    const attempt = await readAttempt(id);
    const sent = attempt ? Date.parse(attempt.at) : Number.NaN;
    if (!Number.isFinite(sent) || nowMs - sent > ATTEMPT_KEPT_MS) await closeAttempt(id);
  }
}

const LIST_URL = "https://api.fal.ai/v1/models/requests/by-endpoint";
const LIST_TIMEOUT_MS = 20_000;
const MAX_LIST_PAGES = 10;
const PAGE_SIZE = "100";

let listRefusalLogged = false;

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
  if (res.status === 401 || res.status === 403) {
    if (!listRefusalLogged) console.warn(`[fal] the key cannot list requests (${res.status})`);
    listRefusalLogged = true;
    return null;
  }
  if (!res.ok) throw Object.assign(new Error(`Lỗi ${res.status}`), { status: res.status });
  return (await res.json()) as ListPage;
}

export async function listRequests(
  endpoint: string,
  window: { start: string; end: string },
): Promise<ListedRequest[]> {
  const key = await getKey();
  if (!key) return [];
  const listed: ListedRequest[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const answer = await listPage(endpoint, window, key, cursor);
    if (!answer) return listed;
    listed.push(...(answer.items ?? []));
    cursor = answer.next_cursor ?? null;
    if (!cursor) break;
  }
  return listed;
}

export type AttemptVerdict =
  | { state: "accepted"; record: RequestRecord }
  | Exclude<Verdict, { state: "accepted" }>;

const recordOfAttempt = (records: readonly RequestRecord[], id: string) =>
  records.find((r) => r.attempt === id && !r.failed);

export async function attemptVerdict(id: string): Promise<AttemptVerdict> {
  const records = await falRequestRecords();
  const written = recordOfAttempt(records, id);
  if (written) {
    await closeAttempt(id);
    return { state: "accepted", record: written };
  }
  const attempt = await readAttempt(id);
  if (!attempt) return { state: "not-sent" };
  const listed = await listRequests(attempt.endpoint, listingWindow(attempt));
  const known = new Set(records.map((r) => r.requestId));
  const verdict = verdictOf(attempt, listed, known, Date.now());
  if (verdict.state === "wait") return verdict;
  if (verdict.state === "not-sent") {
    await closeAttempt(id);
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
  await closeAttempt(id);
  return { state: "accepted", record: record as RequestRecord };
}
