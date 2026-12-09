import { ROUTE_LABEL, type Route } from "./live-plan";
import { frameDeps, frameIdFor, type JobFrame, type JobShot, type VideoJob } from "./video-job";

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
  scenes: number[];
  references: JobFrame[];
}

export function frameInventory(job: VideoJob): FrameUse[] {
  const scenesOf = new Map<string, number[]>();
  for (const shot of job.shots) {
    const id = frameIdFor(shot);
    if (!job.frames.some((f) => f.id === id)) continue;
    scenesOf.set(id, [...(scenesOf.get(id) ?? []), shot.index]);
  }
  const offScreen = (id: string) => !scenesOf.has(id);
  const referencesOf = (frame: JobFrame, seen: Set<string>): JobFrame[] =>
    frameDeps(job, frame)
      .filter((id) => offScreen(id) && !seen.has(id))
      .flatMap((id) => {
        seen.add(id);
        const reference = job.frames.find((f) => f.id === id);
        return reference ? [reference, ...referencesOf(reference, seen)] : [];
      });
  return [...scenesOf].flatMap(([id, scenes]) => {
    const frame = job.frames.find((f) => f.id === id);
    return frame ? [{ frame, scenes, references: referencesOf(frame, new Set()) }] : [];
  });
}

export const frameOfScene = (inventory: readonly FrameUse[], scene: number) =>
  inventory.find((u) => u.scenes.includes(scene));

export type PictureState = "made" | "reused" | "new";

export function pictureState(frame: JobFrame): PictureState {
  if (frame.file) return "made";
  return frame.materialFile && !frame.fresh ? "reused" : "new";
}

export function sharesEarlierPicture(use: FrameUse, scene: number): number | null {
  const owner = use.scenes[0];
  return owner !== undefined && owner !== scene ? owner : null;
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
