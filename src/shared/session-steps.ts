import { beingShortened, boardOrder, inPlay } from "./board";
import type { Script, Session } from "./ipc";
import { committedIds } from "./ready-check";
import { needsStaging, stageable, stagingStatus } from "./staging-status";
import { leftOutVersion } from "./versions";
import type { VideoJob } from "./video-job";

export const hasVideo = (job: VideoJob | null | undefined) =>
  Boolean(job && (job.status === "done" || job.final));

export function jobNeedsYou(job: VideoJob | null | undefined): boolean {
  if (!job) return true;
  if (job.status === "idle") return !job.planning;
  return job.status === "review" || job.status === "stopped" || job.status === "failed";
}

export interface SessionSteps {
  scripts: number;
  scriptsDone: boolean;
  stageable: boolean;
  toStage: number;
  unstarted: number;
  staged: number;
  staging: number;
  sent: number;
  done: number;
  waiting: number;
  running: number;
}

export function sessionSteps(
  session: Session,
  scripts: Script[],
  jobs: ReadonlyMap<string, VideoJob> | null,
  seriesPlaceId: string | null,
  hiddenVersions: ReadonlySet<string> = new Set(),
): SessionSteps {
  const committed = committedIds(session, scripts);
  const finished = inPlay(scripts);
  const sent = finished.filter((s) => committed.includes(s.id));
  const sentJobs = jobs ? sent.map((s) => jobs.get(s.id)) : [];
  const done = sentJobs.filter(hasVideo).length;
  const waiting = sentJobs.filter((j) => !hasVideo(j) && jobNeedsYou(j)).length;
  const onBoard = boardOrder(scripts).filter((s) => s.status !== "failed");
  const statuses = jobs
    ? finished
        .filter((s) => stageable(s) || beingShortened(s))
        .map((s) => ({ id: s.id, status: stagingStatus(jobs.get(s.id), s, seriesPlaceId) }))
        .filter(({ id, status }) => !leftOutVersion(hiddenVersions, id, status, committed))
        .map(({ status }) => status)
    : [];
  const unstarted = statuses.filter((status) => status !== "started");
  const toStage = unstarted.filter(needsStaging).length;
  const writing = onBoard.some((s) => s.status === "writing");
  return {
    scripts: onBoard.length,
    scriptsDone: Boolean(jobs) && onBoard.length > 0 && !writing && toStage === 0,
    stageable: finished.some(stageable),
    toStage,
    unstarted: unstarted.length,
    staged: unstarted.filter((status) => status === "ready").length,
    staging: unstarted.filter((status) => status === "staging").length,
    sent: sent.length,
    done,
    waiting,
    running: jobs ? sent.length - done - waiting : 0,
  };
}
