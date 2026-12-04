import { finishedVideo } from "./material";
import type { VideoJob } from "./video-job";

const MEDIA = /\.(mp4|mp3|wav|m4a|png|jpg|jpeg|webp)$/i;
const WORK_FOLDERS = new Set(["assembly", "recut", "speech-work"]);

export const isMediaFile = (name: string) => MEDIA.test(name);

const isWorkFolder = (name: string) => WORK_FOLDERS.has(name) || name.endsWith(".check");

function collectStrings(value: unknown, into: Set<string>): void {
  if (typeof value === "string") into.add(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, into);
  else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, into);
  }
}

const withoutSpeakingClips = <T extends { segments?: { clip?: string }[] }>(cut: T): T =>
  cut.segments
    ? { ...cut, segments: cut.segments.map(({ clip: _clip, ...segment }) => segment) }
    : cut;

function referencedNames(job: VideoJob): Set<string> {
  const names = new Set<string>();
  collectStrings(
    {
      ...withoutSpeakingClips(job),
      previous: job.previous ? withoutSpeakingClips(job.previous) : undefined,
    },
    names,
  );
  return names;
}

export const SMALL_PICTURES = "small";

export const trimmable = (job: VideoJob) => finishedVideo(job) && !job.recut && !job.oldFiles;

export const packable = (job: VideoJob) => trimmable(job) && !job.packedAt;

const removable = (name: string) => isMediaFile(name) || isWorkFolder(name);

export function packedEntries(job: VideoJob, names: readonly string[]): string[] {
  if (!job.packedAt || !trimmable(job)) return [];
  const kept = new Set([job.final, job.dialogue, SMALL_PICTURES]);
  return names.filter((name) => !kept.has(name) && removable(name));
}

export function spentEntries(job: VideoJob, names: readonly string[]): string[] {
  if (!trimmable(job)) return [];
  const referenced = referencedNames(job);
  return names.filter((name) => !referenced.has(name) && removable(name));
}
