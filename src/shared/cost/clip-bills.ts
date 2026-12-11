import { isRead, type JobSegment } from "../speech";
import { type JobShot, liveSeconds, type VideoJob } from "../video-job";
import { isVideoModelId, motionSec, speechSide, videoModel } from "../video-models";
import { type ClipBill, type ClipRates, measuredClipRates } from "./clip-rates";

const billedUsd = (item: { state: string; costUsd?: number | null; costBilled?: boolean }) =>
  item.state === "done" && item.costBilled && typeof item.costUsd === "number" && item.costUsd > 0
    ? item.costUsd
    : null;

function segmentBill(segment: JobSegment): ClipBill[] {
  const usd = billedUsd(segment);
  if (usd === null || isRead(segment) || !isVideoModelId(segment.model)) return [];
  if (!segment.seconds || !segment.submittedAt) return [];
  return [
    {
      endpoint: speechSide(videoModel(segment.model)).endpoint,
      usd,
      seconds: segment.seconds,
      at: segment.submittedAt,
    },
  ];
}

function shotBill(job: VideoJob, shot: JobShot): ClipBill[] {
  const usd = billedUsd(shot);
  if (usd === null || !shot.endpoint || !isVideoModelId(shot.model) || !shot.submittedAt) {
    return [];
  }
  const seconds = shot.seconds ?? motionSec(videoModel(shot.model), liveSeconds(job, shot));
  return [{ endpoint: shot.endpoint, usd, seconds, at: shot.submittedAt }];
}

export const clipBills = (job: VideoJob): ClipBill[] => [
  ...(job.segments ?? []).flatMap(segmentBill),
  ...job.shots.flatMap((shot) => shotBill(job, shot)),
];

export const clipRatesOf = (jobs: readonly VideoJob[]): ClipRates =>
  measuredClipRates(jobs.flatMap(clipBills));
