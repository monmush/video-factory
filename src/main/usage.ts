import { open, readFile } from "node:fs/promises";
import type { ClaudeLimits, UsageEntry } from "../shared/ipc";
import { openRequests, parseLines, type RequestRecord } from "../shared/request-reconcile";
import { dataFile, writeJsonAtomic } from "./paths";

const LOG = "usage.jsonl";
const LIMITS = "claude-limits.json";
const REQUESTS = "requests.jsonl";

async function appendLineDurably(name: string, entry: Record<string, unknown>) {
  const file = await open(dataFile(name), "a");
  try {
    await file.appendFile(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
}

let requestsLogged: Promise<Set<string>> | null = null;

const loggedRequestIds = () => {
  requestsLogged ??= readFile(dataFile(LOG), "utf8")
    .catch(() => "")
    .then(
      (text) =>
        new Set(
          parseLines<{ requestId?: unknown }>(text).flatMap((u) =>
            typeof u.requestId === "string" ? [u.requestId] : [],
          ),
        ),
    );
  return requestsLogged;
};

type UsageLine = Omit<UsageEntry, "at"> & Record<string, unknown>;

export async function logUsage(entry: UsageLine) {
  await appendLineDurably(LOG, entry);
  if (typeof entry.requestId === "string") (await loggedRequestIds()).add(entry.requestId);
}

export async function logRequestUsageOnce(
  entry: UsageLine & { requestId: string },
): Promise<boolean> {
  const logged = await loggedRequestIds();
  if (logged.has(entry.requestId)) return false;
  logged.add(entry.requestId);
  try {
    await appendLineDurably(LOG, entry);
  } catch (error) {
    logged.delete(entry.requestId);
    throw error;
  }
  return true;
}

export async function recordSubmitted(
  entry: { provider: string; requestId: string } & Record<string, unknown>,
) {
  await appendLineDurably(REQUESTS, entry);
}

export async function recordFailed(entry: { provider: string; requestId: string }) {
  await recordSubmitted({ ...entry, failed: true });
}

export async function falRequestRecords(): Promise<RequestRecord[]> {
  const text = await readFile(dataFile(REQUESTS), "utf8").catch(() => "");
  return parseLines<RequestRecord>(text).filter((r) => r.provider === "fal");
}

export async function openFalRequests(): Promise<RequestRecord[]> {
  const read = (name: string) => readFile(dataFile(name), "utf8").catch(() => "");
  const requests = parseLines<RequestRecord>(await read(REQUESTS)).filter(
    (r) => r.provider === "fal",
  );
  return openRequests(requests, parseLines<{ requestId?: string }>(await read(LOG)));
}

export async function saveClaudeLimits(limits: ClaudeLimits) {
  await writeJsonAtomic(dataFile(LIMITS), limits);
}

export async function readClaudeLimits(): Promise<ClaudeLimits | null> {
  try {
    return JSON.parse(await readFile(dataFile(LIMITS), "utf8"));
  } catch {
    return null;
  }
}
