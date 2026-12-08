import { boardOrder } from "@shared/board";
import type { Session } from "@shared/ipc";
import { sessionLabel } from "@shared/session-name";
import { useBoard } from "./board";

export function useScriptTitles(sessionId: string): string[] {
  const board = useBoard(sessionId);
  return board ? boardOrder(board.scripts).map((s) => s.title) : [];
}

export function useSessionLabel(session: Session): string {
  return sessionLabel(session, useScriptTitles(session.id));
}
