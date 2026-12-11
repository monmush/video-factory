import { BrowserWindow } from "electron";
import {
  type BatchesSeen,
  type BatchOutcome,
  batchNotice,
  watchBatches,
  worthTelling,
} from "../../../shared/batch-outcome";
import {
  keepsRunnerBusy,
  type PaidWork,
  paidWork,
  videosBeingMade,
} from "../../../shared/paid-work";
import { getWorkspace } from "../../store";
import { batchSettled, dockBadge, stayAwakeWhile } from "../../unattended";
import { clipRatesNow, jobs, stagings } from "./state";

let makingShown = "{}";

let batchesSeen: BatchesSeen = {};

let ordered: Record<string, readonly string[]> = {};

export function noteOrdered(sessionId: string, scriptIds: readonly string[]) {
  const { [sessionId]: _, ...others } = ordered;
  ordered = scriptIds.length ? { ...others, [sessionId]: scriptIds } : others;
  noticeMaking();
}

export function noticeMaking() {
  const counts = videosBeingMadeNow();
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  stayAwakeWhile(isStaging() || [...jobs.values()].some(keepsRunnerBusy));
  const shown = JSON.stringify(counts);
  const changed = shown !== makingShown;
  if (changed) dockBadge(total);
  tellSettledBatches();
  if (!changed) return;
  makingShown = shown;
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send("video:making", counts);
}

const batchSettledListeners = new Set<(sessionId: string) => void>();

export function onBatchSettled(listener: (sessionId: string) => void): () => void {
  batchSettledListeners.add(listener);
  return () => batchSettledListeners.delete(listener);
}

function tellSettledBatches() {
  const watched = watchBatches(batchesSeen, [...jobs.values()], ordered);
  batchesSeen = watched.seen;
  for (const { sessionId } of watched.settled) {
    for (const listener of batchSettledListeners) listener(sessionId);
  }
  for (const outcome of watched.settled.filter(worthTelling)) void tell(outcome);
}

async function tell(outcome: BatchOutcome) {
  const session = (await getWorkspace()).sessions.find((s) => s.id === outcome.sessionId);
  if (session) batchSettled(batchNotice(outcome, session.name), session.id);
}

export const videosBeingMadeNow = () => videosBeingMade([...jobs.values()]);

export const paidWorkNow = (): PaidWork => paidWork([...jobs.values()], clipRatesNow());

export const isStaging = () => stagings.size > 0;
