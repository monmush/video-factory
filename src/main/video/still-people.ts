import { type SendUnderway, stillRedoFits } from "../../shared/cost/ceiling";
import type { ClipRates } from "../../shared/cost/clip-rates";
import {
  FACE_STILL_SHOWN,
  frameModelId,
  type JobFrame,
  jobPhase,
  stillAccepted,
  stillRefused,
  stillToDrawAgain,
  type VideoJob,
} from "../../shared/video-job";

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

export interface StillLook {
  frameId: string;
  file: string;
  check: StillCheck;
  autoFix: boolean;
  underway: readonly SendUnderway[];
  rates: ClipRates;
  at: string;
}

const withFrame = (job: VideoJob, frameId: string, frame: JobFrame): VideoJob => ({
  ...job,
  frames: job.frames.map((f) => (f.id === frameId ? frame : f)),
});

function drawnAgain(job: VideoJob, frame: JobFrame, look: StillLook): VideoJob | null {
  if (job.status !== "running") return null;
  const take = {
    file: look.file,
    problem: look.check.problem ?? "",
    facesShown: look.check.facesShown,
  };
  const next = withFrame(
    job,
    frame.id,
    stillToDrawAgain(frame, take, frameModelId(job, frame), look.at),
  );
  return stillRedoFits(next, frame.id, look.underway, look.rates) ? next : null;
}

export function stillLooked(job: VideoJob, look: StillLook): VideoJob {
  const frame = job.frames.find((f) => f.id === look.frameId);
  if (!frame) return job;
  const situation = { redone: Boolean(frame.redone), speakerUnseen: Boolean(job.speechReadOnly) };
  const redo =
    stillVerdict(look.check, { ...situation, autoFix: look.autoFix }) === "draw-again"
      ? drawnAgain(job, frame, look)
      : null;
  if (redo) return redo;
  if (stillVerdict(look.check, { ...situation, autoFix: false }) === "refuse") {
    return withFrame(job, frame.id, stillRefused(frame, FACE_STILL_SHOWN));
  }
  const model = frameModelId(job, frame);
  const done = withFrame(
    job,
    frame.id,
    stillAccepted(frame, look.file, look.check.problem, model, look.at),
  );
  return jobPhase(done) === "shots" ? { ...done, phaseStartedAt: look.at } : done;
}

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
