import type { JobFrame } from "../../shared/video-job";

export function characterPeopleProblem(
  frame: Pick<JobFrame, "people" | "framing">,
  seen: number | undefined,
): string | null {
  if (seen === undefined) return null;
  if (frame.people) {
    return seen < 1 || seen > frame.people ? `${seen} people, should be ${frame.people}` : null;
  }
  return !/shoulder/i.test(frame.framing ?? "") && seen !== 1 ? `${seen} people` : null;
}

export interface SeenPeople {
  people?: number;
  faces?: number;
}

const facesProblem = (faces: number | undefined) =>
  faces ? `${faces} readable face${faces > 1 ? "s" : ""}, should show none` : null;

export const facesWhereNoneBelong = (
  frame: Pick<JobFrame, "kind">,
  seen: SeenPeople,
  seated: number,
): boolean => frame.kind !== "character" && seated === 0 && Boolean(seen.faces);

export interface StillCheck {
  problem: string | null;
  facesShown: boolean;
}

export const NO_PROBLEM: StillCheck = { problem: null, facesShown: false };

export type StillVerdict = "keep" | "draw-again" | "refuse";

export interface StillSituation {
  redone: boolean;
  autoFix: boolean;
  speakerUnseen: boolean;
}

export function stillVerdict(
  check: StillCheck,
  { redone, autoFix, speakerUnseen }: StillSituation,
): StillVerdict {
  if (!check.problem) return "keep";
  if (autoFix && !redone) return "draw-again";
  return speakerUnseen && check.facesShown ? "refuse" : "keep";
}

export const FACE_STILL_SHOWN = "Ảnh vẫn lộ mặt. Hãy làm lại ảnh này.";

export function scenePeopleProblem(
  frame: Pick<JobFrame, "kind">,
  seen: SeenPeople,
  seated: number,
): string | null {
  if (frame.kind === "character") return null;
  if (seated === 0) return facesProblem(seen.faces);
  if (frame.kind !== "wide" || seen.people === undefined) return null;
  return seen.people === seated ? null : `${seen.people} people, should be ${seated}`;
}
