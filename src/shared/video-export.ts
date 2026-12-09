import { boardOrder, scriptNumber } from "./board";
import { deliveredSec, type SeriesBookends } from "./bookends";
import type { Script } from "./ipc";
import { jobTempo } from "./tempo";
import type { VideoJob } from "./video-job";

export interface ExportVersion {
  version: string;
  label: string;
  inUse: boolean;
  final: string;
  seconds: number | null;
}

export interface ExportVideo {
  scriptId: string;
  number: number;
  title: string;
  seconds: number | null;
  picked: boolean;
  savedAt: string | null;
  versions: ExportVersion[];
}

export interface ExportPick {
  scriptId: string;
  version: string;
}

export interface ExportFile extends ExportPick {
  number: number;
  final: string;
  inUse: boolean;
  base: string;
}

const pickKey = (pick: ExportPick) => `${pick.scriptId}|${pick.version}`;

const VERSION_IN_USE = "in-use";

const finishedVersions = (job: VideoJob, bookends?: SeriesBookends): ExportVersion[] =>
  job.status === "done" && job.final
    ? [
        {
          version: VERSION_IN_USE,
          label: "Bản đang dùng",
          inUse: true,
          final: job.final,
          seconds:
            job.finalSec === undefined ? null : deliveredSec(job.finalSec, jobTempo(job), bookends),
        },
      ]
    : [];

const firstChoice = (video: ExportVideo) =>
  (video.versions.find((v) => v.inUse) ?? video.versions[0]) as ExportVersion;

export function exportableVideos(
  scripts: Script[],
  jobs: ReadonlyMap<string, VideoJob>,
  bookends?: SeriesBookends,
): ExportVideo[] {
  return boardOrder(scripts).flatMap((script) => {
    const job = jobs.get(script.id);
    if (script.status !== "ready" || !job) return [];
    const finished = finishedVersions(job, bookends);
    if (!finished.length) return [];
    const video: ExportVideo = {
      scriptId: script.id,
      number: scriptNumber(script),
      title: script.title || job.title,
      seconds: null,
      picked: Boolean(job.picked),
      savedAt: job.savedAt ?? null,
      versions: finished,
    };
    return [{ ...video, seconds: firstChoice(video).seconds }];
  });
}

export const pickedVideos = (videos: readonly ExportVideo[]): ExportPick[] =>
  videos
    .filter((v) => v.picked)
    .map((v) => ({ scriptId: v.scriptId, version: firstChoice(v).version }));

export const allPicked = (videos: readonly ExportVideo[]) =>
  videos.length > 0 && videos.every((v) => v.picked);

export const pickAllChange = (videos: readonly ExportVideo[]) => ({
  scriptIds: videos.map((v) => v.scriptId),
  picked: !allPicked(videos),
});

export const safeFileTitle = (title: string) =>
  title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "video";

export interface BatchNames {
  series: string | undefined;
  session: string;
}

const localDay = (at: Date) =>
  [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

const shownInFinder = (name: string | undefined) => name?.trim().replace(/^[.\s]+/, "") ?? "";

export const batchFolderName = (names: BatchNames, at: Date) =>
  `${safeFileTitle(shownInFinder(names.series) || shownInFinder(names.session))} ${localDay(at)}`;

export function exportPlan(
  videos: ExportVideo[],
  picks: ExportPick[],
): { files: ExportFile[]; unknown: ExportPick[] } {
  const wanted = new Set(picks.map(pickKey));
  const files = videos.flatMap((video) => {
    const chosen = video.versions.filter((v) =>
      wanted.has(pickKey({ scriptId: video.scriptId, version: v.version })),
    );
    const base = `${String(video.number).padStart(2, "0")} ${safeFileTitle(video.title)}`;
    return chosen.map(
      (v): ExportFile => ({
        scriptId: video.scriptId,
        version: v.version,
        number: video.number,
        final: v.final,
        inUse: v.inUse,
        base: chosen.length > 1 ? `${base} (${safeFileTitle(v.label)})` : base,
      }),
    );
  });
  const found = new Set(files.map(pickKey));
  const unknown = [...new Map(picks.map((p) => [pickKey(p), p])).values()].filter(
    (p) => !found.has(pickKey(p)),
  );
  return { files, unknown };
}

export const sameFileName = (name: string) => name.normalize("NFC").toLowerCase();

export function freeFileName(base: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.mp4` : `${base} ${n}.mp4`;
    if (!taken.has(sameFileName(name))) return name;
  }
}

export function formatClock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
