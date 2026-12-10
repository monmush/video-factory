import { type SendUnderway, stepOfSend } from "../../../shared/cost/ceiling";
import { stepKey } from "../../../shared/paid-work";
import type { JobStep, VideoJob } from "../../../shared/video-job";
import { requestsInFlight } from "../../../shared/video-queue";
import { actionsHeldUntil, busy, inProgress, jobKey, sendsUnderway, underwayPrices } from "./state";
import { schedule } from "./store";

export async function underway<T>(
  busyKey: string,
  send: SendUnderway,
  work: () => Promise<T>,
): Promise<T> {
  sendsUnderway.add(busyKey);
  underwayPrices.set(busyKey, send);
  try {
    return await work();
  } finally {
    sendsUnderway.delete(busyKey);
    underwayPrices.delete(busyKey);
  }
}

export function underwayOf(key: string): SendUnderway[] {
  return [...underwayPrices]
    .filter(([busyKey]) => busyKey.startsWith(`${key}|`))
    .map(([, send]) => send);
}

export function underwayBesides(key: string, step: JobStep): SendUnderway[] {
  const mine = stepKey(step);
  return underwayOf(key).filter(({ action }) => {
    const other = stepOfSend(action);
    return !other || stepKey(other) !== mine;
  });
}

export function placesTaken(all: readonly VideoJob[]): Set<string> {
  const inFlight = all.flatMap((job) =>
    requestsInFlight(job).map((item) => `${jobKey(job)}|${item}`),
  );
  return new Set([...inFlight, ...sendsUnderway]);
}

export function occupy<T>(busyKey: string, work: () => Promise<T>): Promise<T> {
  busy.add(busyKey);
  const running = work().finally(() => {
    busy.delete(busyKey);
    if (inProgress.get(busyKey) === settled) inProgress.delete(busyKey);
    schedule();
  });
  const settled = running.then(
    () => undefined,
    () => undefined,
  );
  inProgress.set(busyKey, settled);
  return running;
}

export async function occupyWhenFree<T>(busyKey: string, work: () => Promise<T>): Promise<T> {
  for (let current = inProgress.get(busyKey); current; current = inProgress.get(busyKey)) {
    await current;
  }
  return occupy(busyKey, work);
}

export function busyFor(key: string): Set<string> {
  const prefix = `${key}|`;
  return new Set([...busy].filter((b) => b.startsWith(prefix)).map((b) => b.slice(prefix.length)));
}

const UNCERTAIN_RECHECK_MS = 20_000;

export function holdStep(key: string, step: JobStep) {
  actionsHeldUntil.set(`${key}|${stepKey(step)}`, Date.now() + UNCERTAIN_RECHECK_MS);
}

const MATERIAL_RECHECK_MS = 2000;

export function heldForAnotherVideo(busyKey: string, waits: boolean, what: string): boolean {
  if (!waits) {
    actionsHeldUntil.delete(busyKey);
    return false;
  }
  if (!actionsHeldUntil.has(busyKey)) console.log(`[video] ${what} waits for another video`);
  actionsHeldUntil.set(busyKey, Date.now() + MATERIAL_RECHECK_MS);
  return true;
}
