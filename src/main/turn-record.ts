import { AsyncLocalStorage } from "node:async_hooks";
import type { TurnChange } from "../shared/ipc";

const turn = new AsyncLocalStorage<TurnChange[]>();

export function recordTurnChange(change: TurnChange): void {
  turn.getStore()?.push(change);
}

export async function collectTurnChanges<T>(
  work: () => Promise<T>,
  keep: (changes: TurnChange[]) => Promise<void>,
): Promise<T> {
  const changes: TurnChange[] = [];
  try {
    return await turn.run(changes, work);
  } finally {
    if (changes.length) await keep(changes);
  }
}
