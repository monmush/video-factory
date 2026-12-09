import { notLongerThanNewClip, plannedMotion } from "./material";
import { shotAskedSec, shotModelId } from "./model-requests";
import {
  frameFor,
  frameModelId,
  type JobFrame,
  type JobShot,
  plannedFrame,
  type VideoJob,
} from "./video-job";
import { queuedBefore } from "./video-queue";
import type { JobVoice } from "./voice-step";

export const mayTakeFromMaterial = (job: Pick<VideoJob, "live">, frame: JobFrame) =>
  plannedFrame(job, frame) && Boolean(frame.material) && !frame.fresh && !frame.note;

export const mayReplayClip = (job: Pick<VideoJob, "live">, shot: JobShot, frame: JobFrame) =>
  Boolean(job.live) &&
  shot.route === "motion" &&
  !shot.fallback &&
  frame.source === "material" &&
  Boolean(frame.material) &&
  !frame.fresh;

const sameVideo = (a: VideoJob, b: VideoJob) =>
  a.sessionId === b.sessionId && a.scriptId === b.scriptId;

const otherRunningInSeries = (job: VideoJob, all: readonly VideoJob[]) =>
  all.filter((j) => j.status === "running" && j.seriesId === job.seriesId && !sameVideo(j, job));

const madeHere = (frame: JobFrame) =>
  Boolean(frame.file) && frame.source === "generated" && !frame.check;

const beingSent = (frame: JobFrame) => !frame.error && Boolean(frame.requestId || frame.sending);

const stillToMake = (other: VideoJob, frame: JobFrame, job: VideoJob) =>
  !frame.file && (beingSent(frame) || (!frame.error && queuedBefore(other, job) < 0));

export type FromAnotherVideo = "no" | "being-made" | "being-filed";

export function sharedPicture(
  job: VideoJob,
  frame: JobFrame,
  all: readonly VideoJob[],
): FromAnotherVideo {
  if (!mayTakeFromMaterial(job, frame)) return "no";
  const sharing = otherRunningInSeries(job, all).flatMap((other) =>
    other.frames
      .filter(
        (f) =>
          f.material === frame.material &&
          mayTakeFromMaterial(other, f) &&
          frameModelId(other, f) === frameModelId(job, frame),
      )
      .map((f) => ({ other, frame: f })),
  );
  if (sharing.some((s) => stillToMake(s.other, s.frame, job))) return "being-made";
  return sharing.some((s) => madeHere(s.frame)) ? "being-filed" : "no";
}

const plannedSec = (shot: JobShot) =>
  shot.start !== undefined && shot.end !== undefined ? shot.end - shot.start : null;

const notYetMade = (shot: JobShot) =>
  shot.state === "planned" || shot.state === "queued" || shot.state === "rendering";

const madeToBeFiled = (shot: JobShot) =>
  shot.state === "done" && Boolean(shot.clip) && !shot.reused;

const silentMotion = (shot: JobShot) => shot.route === "motion" && !shot.fallback && !shot.speech;

export function sharedClip(
  job: VideoJob,
  shot: JobShot,
  frame: JobFrame,
  all: readonly VideoJob[],
): FromAnotherVideo {
  const wanted = plannedSec(shot);
  const motion = plannedMotion(job, shot);
  if (!mayReplayClip(job, shot, frame) || wanted === null || !motion) return "no";
  const lengthNotKnownYet = (s: JobShot) => plannedSec(s) === null;
  const newClipSec = shotAskedSec(job, shot);
  const fits = (other: VideoJob, s: JobShot) =>
    lengthNotKnownYet(s) ||
    ((plannedSec(s) as number) >= wanted &&
      notLongerThanNewClip(shotAskedSec(other, s) ?? (plannedSec(s) as number), newClipSec));
  const sameClip = otherRunningInSeries(job, all).flatMap((other) => {
    const maker = other.frames.find(
      (f) =>
        f.material === frame.material &&
        mayTakeFromMaterial(other, f) &&
        madeHere(f) &&
        frameModelId(other, f) === frameModelId(job, frame),
    );
    return maker
      ? other.shots.filter(
          (s) =>
            silentMotion(s) &&
            frameFor(other, s)?.id === maker.id &&
            plannedMotion(other, s) === motion &&
            shotModelId(other, s) === shotModelId(job, shot) &&
            fits(other, s),
        )
      : [];
  });
  if (sameClip.some(notYetMade)) return "being-made";
  return sameClip.some(madeToBeFiled) ? "being-filed" : "no";
}

const voiceStillToMake = (other: VideoJob, voice: JobVoice, job: VideoJob) =>
  !voice.ready &&
  !voice.error &&
  (Boolean(voice.requestId || voice.sending) || queuedBefore(other, job) < 0);

export const sharedVoice = (
  job: VideoJob,
  voice: Pick<JobVoice, "file">,
  all: readonly VideoJob[],
) =>
  all.some(
    (other) =>
      other.status === "running" &&
      !sameVideo(other, job) &&
      (other.voices ?? []).some((v) => v.file === voice.file && voiceStillToMake(other, v, job)),
  );
