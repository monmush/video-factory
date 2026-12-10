import { beingShortened, boardOrder } from "./board";
import type { Script, Session } from "./ipc";
import { committedIds } from "./ready-check";
import { stageable } from "./staging-status";

export type VideoPart = "scripts" | "staging" | "videos";

export function partOpens(
  part: VideoPart,
  scriptId: string,
  session: Session,
  scripts: Script[],
): boolean {
  const script = boardOrder(scripts).find((s) => s.id === scriptId);
  if (!script) return false;
  if (part === "scripts") return true;
  if (part === "staging") return stageable(script) || beingShortened(script);
  return script.status === "ready" && committedIds(session, scripts).includes(script.id);
}
