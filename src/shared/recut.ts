import type { SessionSettings } from "./ipc";
import type { JobCut, VideoJob } from "./video-job";

export const subtitlesWanted = (settings: SessionSettings | undefined) =>
  settings?.subtitles !== false;

export const hasSubtitles = (cut: Pick<JobCut, "subtitles">) => cut.subtitles !== false;

export const subtitlesFlag = (on: boolean): Pick<JobCut, "subtitles"> =>
  on ? {} : { subtitles: false };

export const subtitlesBeingMade = (job: VideoJob, wanted: boolean) =>
  job.recut ? !hasSubtitles(job) : job.final ? hasSubtitles(job) : wanted;

export const needsRecut = (job: VideoJob, wanted: boolean) =>
  !job.dubbed &&
  !job.recut &&
  !job.packedAt &&
  job.status === "done" &&
  Boolean(job.final) &&
  hasSubtitles(job) !== wanted;

export function followingSubtitles(job: VideoJob, wanted: boolean, cutOnDisk: boolean): VideoJob {
  const { recutError: _, ...rest } = job;
  if (needsRecut(job, wanted) && cutOnDisk) return { ...rest, recut: true, assembleProgress: 0 };
  return job.recutError ? rest : job;
}

const PLAIN = "-plain";

export function recutFile(final: string, subtitles: boolean): string {
  const dot = final.lastIndexOf(".");
  const stem = dot > 0 ? final.slice(0, dot) : final;
  const ext = dot > 0 ? final.slice(dot) : "";
  const base = stem.endsWith(PLAIN) ? stem.slice(0, -PLAIN.length) : stem;
  return `${base}${subtitles ? "" : PLAIN}${ext}`;
}

const stillRecutting = (job: VideoJob, from: string) => Boolean(job.recut) && job.final === from;

const withoutRecut = (job: VideoJob): VideoJob => {
  const { recut: _, recutError: __, subtitles: ___, assembleProgress: ____, ...rest } = job;
  return rest;
};

export function recutMade(
  job: VideoJob,
  from: string,
  made: { final: string; finalSec: number; subtitles: boolean },
): VideoJob {
  if (!stillRecutting(job, from)) return job;
  return {
    ...withoutRecut(job),
    final: made.final,
    finalSec: made.finalSec,
    ...subtitlesFlag(made.subtitles),
  };
}

export function recutFailed(job: VideoJob, from: string, error: string): VideoJob {
  if (!stillRecutting(job, from)) return job;
  return { ...withoutRecut(job), ...subtitlesFlag(hasSubtitles(job)), recutError: error };
}

export function recutSkipped(job: VideoJob, from: string): VideoJob {
  if (!stillRecutting(job, from)) return job;
  return { ...withoutRecut(job), ...subtitlesFlag(hasSubtitles(job)) };
}
