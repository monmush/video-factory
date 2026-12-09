import { framesToMake, replaysMaterialClip } from "./cost/estimate";
import { ROUTE_LABEL, type Route } from "./live-plan";
import { segmentAskedSec, shotAskedSec } from "./model-requests";
import { isRead, type JobSegment, requestKept } from "./speech";
import {
  frameDeps,
  frameIdFor,
  type JobFrame,
  type JobShot,
  madeByProvider,
  type VideoJob,
} from "./video-job";

export const TREATMENT_ROUTES: readonly Route[] = ["lip-sync", "still-move", "motion", "product"];

export function treatmentRoute(shot: Pick<JobShot, "route" | "fallback">): Route | null {
  if (!shot.route) return null;
  return shot.fallback && shot.route === "motion" ? "still-move" : shot.route;
}

export function treatmentOf(shot: Pick<JobShot, "route" | "fallback">): string | null {
  const route = treatmentRoute(shot);
  return route ? ROUTE_LABEL[route] : null;
}

export interface FrameUse {
  frame: JobFrame;
  number: number | null;
  scenes: number[];
  feeds: number[];
  toMake: boolean;
}

export function frameInventory(job: VideoJob): FrameUse[] {
  const scenesOf = new Map<string, number[]>();
  for (const shot of job.shots) {
    const id = frameIdFor(shot);
    if (!job.frames.some((f) => f.id === id)) continue;
    scenesOf.set(id, [...(scenesOf.get(id) ?? []), shot.index]);
  }
  const making = new Set(framesToMake(job).map((f) => f.id));
  const onScreen = [...scenesOf.keys()];
  const numberOf = (id: string) => {
    const at = onScreen.indexOf(id);
    return at < 0 ? null : at + 1;
  };
  const uses = job.frames.map((frame) => ({
    frame,
    number: numberOf(frame.id),
    scenes: scenesOf.get(frame.id) ?? [],
    feeds: job.frames
      .filter((other) => frameDeps(job, other).includes(frame.id))
      .flatMap((other) => numberOf(other.id) ?? []),
    toMake: making.has(frame.id),
  }));
  return [
    ...uses.filter((u) => u.number !== null).sort((a, b) => (a.number ?? 0) - (b.number ?? 0)),
    ...uses.filter((u) => u.number === null),
  ];
}

export const frameOfScene = (inventory: readonly FrameUse[], scene: number) =>
  inventory.find((u) => u.scenes.includes(scene));

export interface StagingFacts {
  scenes: number;
  onScreen: number;
  newPictures: number;
  speakingSec: number | null;
  movingSec: number | null;
}

const stillToMake = (item: { state: string; requestId?: string }) =>
  item.state !== "done" && item.state !== "rendering" && !requestKept(item);

const speaks = (shot: JobShot) =>
  (shot.route ?? (shot.kind === "speaker" || shot.kind === "listener" ? "lip-sync" : null)) ===
  "lip-sync";

function sumOf(seconds: readonly (number | null)[]): number | null {
  return seconds.some((s) => s === null) ? null : seconds.reduce<number>((n, s) => n + (s ?? 0), 0);
}

const segmentToSpeak = (s: JobSegment) => stillToMake(s) && !s.swap && !isRead(s);

export function stagingFacts(job: VideoJob): StagingFacts | null {
  if (!job.plan || job.planning) return null;
  const paidShots = job.shots.filter((s) => madeByProvider(s) && stillToMake(s));
  const speakingSec = sumOf([
    ...(job.segments ?? []).filter(segmentToSpeak).map((s) => segmentAskedSec(job, s)),
    ...paidShots.filter(speaks).map((s) => shotAskedSec(job, s)),
  ]);
  const movingSec = sumOf(
    paidShots
      .filter((s) => !speaks(s) && !replaysMaterialClip(job, s))
      .map((s) => shotAskedSec(job, s)),
  );
  return {
    scenes: job.shots.length,
    onScreen: frameInventory(job).filter((u) => u.number !== null).length,
    newPictures: framesToMake(job).length,
    speakingSec,
    movingSec,
  };
}

export function scenesText(scenes: readonly number[]): string {
  const numbers = [...scenes].sort((a, b) => a - b).map((i) => i + 1);
  const first = numbers[0];
  const last = numbers.at(-1);
  if (first === undefined || last === undefined) return "";
  if (numbers.length === 1) return `${first}`;
  const contiguous = last - first === numbers.length - 1;
  if (contiguous && numbers.length > 2) return `${first} đến ${last}`;
  return `${numbers.slice(0, -1).join(", ")} và ${last}`;
}
