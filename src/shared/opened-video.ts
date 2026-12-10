import { beingShortened, boardOrder } from "./board";
import type { Script, Session } from "./ipc";
import { committedIds } from "./ready-check";
import { stageable } from "./staging-status";

export type SessionStep = "scripts" | "staging" | "videos" | "download";

export interface StepSearch {
  script?: string;
  video?: string;
}

export function openedVideo(step: SessionStep | null, search: StepSearch): string | null {
  if (step === "scripts") return search.script ?? null;
  if (step === "staging" || step === "videos") return search.video ?? null;
  return null;
}

export function searchKeepingVideo(
  step: SessionStep,
  opened: string | null,
  session: Session,
  scripts: Script[],
): StepSearch {
  const script = opened ? boardOrder(scripts).find((s) => s.id === opened) : undefined;
  if (!script) return {};
  if (step === "scripts") return { script: script.id };
  if (step === "staging")
    return stageable(script) || beingShortened(script) ? { video: script.id } : {};
  if (step === "videos")
    return script.status === "ready" && committedIds(session, scripts).includes(script.id)
      ? { video: script.id }
      : {};
  return { video: script.id };
}
