import type { TurnChange } from "../shared/ipc";
import { canUndoIn, isStored, undoIn, withChanges } from "../shared/turn-changes";
import * as board from "./board";
import { turnUndo } from "./board-undo";
import { getWorkspace, mutate } from "./store";
import { collectTurnChanges } from "./turn-record";
import * as video from "./video/runner";

export const CHANGED_SINCE = "Đã có thay đổi mới hơn sau lần này nên không hoàn tác được.";

export const PARTLY_UNDONE =
  "Chỉ hoàn tác được một phần vì vừa có thay đổi mới hơn ở cùng chỗ. Phần còn lại giữ nguyên.";

type DirectionChange = Extract<TurnChange, { kind: "direction" }>;

export const withUndo = <T>(sessionId: string, log: board.TurnLog, work: () => Promise<T>) =>
  collectTurnChanges(work, async (changes) => {
    await board.mutateBoard(sessionId, (b) => {
      const undo = turnUndo(b, log);
      if (undo) undo.changes = withChanges(undo.changes, changes);
    });
  });

const directions = (changes: TurnChange[]) =>
  changes.filter((c): c is DirectionChange => c.kind === "direction");

export async function assertUndoable(changes: TurnChange[]): Promise<void> {
  const ws = await getWorkspace();
  if (!changes.filter(isStored).every((c) => canUndoIn(ws, c))) throw new Error(CHANGED_SINCE);
  for (const change of directions(changes)) {
    if (!(await video.directionUndoable(change))) throw new Error(CHANGED_SINCE);
  }
}

export async function undoChanges(changes: TurnChange[]): Promise<boolean> {
  const stored = changes.filter(isStored).reverse();
  let undone = true;
  if (stored.length) {
    undone = await mutate((ws) => stored.map((c) => undoIn(ws, c)).every(Boolean));
  }
  for (const change of directions(changes).reverse()) {
    undone = (await video.undoDirection(change)) && undone;
  }
  return undone;
}
