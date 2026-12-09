import { makingVideo } from "./paid-work";
import type { VideoJob } from "./video-job";

export interface BatchOutcome {
  sessionId: string;
  done: number;
  failed: number;
  review: number;
}

export type BatchesSeen = Readonly<Record<string, readonly string[]>>;

type BatchJob = Pick<VideoJob, "sessionId" | "scriptId" | "status">;

function outcomeOf(sessionId: string, members: readonly string[], jobs: readonly BatchJob[]) {
  const outcome: BatchOutcome = { sessionId, done: 0, failed: 0, review: 0 };
  for (const job of jobs) {
    if (job.sessionId !== sessionId || !members.includes(job.scriptId)) continue;
    if (job.status === "done" || job.status === "failed" || job.status === "review") {
      outcome[job.status] += 1;
    }
  }
  return outcome;
}

export function watchBatches(
  seen: BatchesSeen,
  jobs: readonly BatchJob[],
  ordered: BatchesSeen = {},
): { seen: BatchesSeen; settled: BatchOutcome[] } {
  const making = jobs.filter(makingVideo);
  const sessions = new Set([
    ...Object.keys(seen),
    ...Object.keys(ordered),
    ...making.map((job) => job.sessionId),
  ]);
  const next: Record<string, readonly string[]> = {};
  const settled: BatchOutcome[] = [];
  for (const sessionId of sessions) {
    const makingHere = making.filter((job) => job.sessionId === sessionId);
    const orderedHere = ordered[sessionId] ?? [];
    const members = [
      ...new Set([
        ...(seen[sessionId] ?? []),
        ...orderedHere,
        ...makingHere.map((job) => job.scriptId),
      ]),
    ];
    if (makingHere.length || orderedHere.length) next[sessionId] = members;
    else if (members.length) settled.push(outcomeOf(sessionId, members, jobs));
  }
  return { seen: next, settled };
}

export const worthTelling = (o: BatchOutcome) => o.done + o.failed + o.review > 0;

export function batchNotice(
  o: BatchOutcome,
  sessionName: string,
): { title: string; body: string; needsALook: boolean } {
  if (o.review > 0) {
    return { title: "Chờ bạn nghe và xem cảnh chính", body: sessionName, needsALook: true };
  }
  if (o.failed === 0) {
    return { title: `Đã xong ${o.done} video`, body: sessionName, needsALook: false };
  }
  if (o.done > 0) {
    return { title: `Đã xong ${o.done} video`, body: `${o.failed} video lỗi`, needsALook: true };
  }
  return { title: `${o.failed} video lỗi`, body: sessionName, needsALook: true };
}
