import type { ModelKind } from "./models";
import { isRead } from "./speech";
import { type FixChange, voiceSegmentAt } from "./video-fix";
import {
  failedSegmentAt,
  frameFor,
  isGenerated,
  type JobShot,
  madeByProvider,
  type VideoJob,
} from "./video-job";
import { swapFailed } from "./voice-swap";

export type RedoTarget = "voice" | "clip" | "picture";

const madeByAModel = (shot: JobShot) => madeByProvider(shot) || Boolean(shot.speech);

export function redoTargets(job: VideoJob, shot: JobShot): RedoTarget[] {
  const frame = frameFor(job, shot);
  const picture = Boolean(frame?.file && isGenerated(job));
  const clip = job.status !== "review" && madeByAModel(shot);
  const voice = job.status !== "review" && Boolean(voiceSegmentAt(job, shot.index));
  const visual: RedoTarget[] = picture && clip ? ["clip", "picture"] : [clip ? "clip" : "picture"];
  return voice ? ["voice", ...visual] : visual;
}

export const asksForWishAndModel = (target: RedoTarget) => target !== "voice";

export function redoKind(shot: JobShot, target: RedoTarget): ModelKind {
  if (target === "picture") return "image";
  return shot.speech ? "speech" : "motion";
}

export function redoChange(
  job: VideoJob,
  shot: JobShot,
  target: RedoTarget,
  note = "",
  model?: string,
): FixChange {
  if (target === "voice") return { op: "redo_voice", shot: shot.index };
  const frame = frameFor(job, shot);
  const extra = { ...(note.trim() ? { note: note.trim() } : {}), ...(model ? { model } : {}) };
  if (target === "picture" && frame && madeByAModel(shot)) {
    return { op: "redo_still", frame: frame.id, ...extra };
  }
  return { op: "redo_shot", shot: shot.index, ...extra };
}

export const readSegmentOf = (job: Pick<VideoJob, "segments">, shot: Pick<JobShot, "index">) =>
  job.segments?.find((s) => isRead(s) && s.shots.includes(shot.index));

export const failedVoiceAt = (job: VideoJob, index: number) => {
  const failed = failedSegmentAt(job, index);
  return failed && (isRead(failed) || swapFailed(failed)) ? failed : undefined;
};
