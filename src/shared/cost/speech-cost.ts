import { segmentAskedSec, segmentEstimateUsd } from "../model-requests";
import { isRead, type JobSegment, requestKept } from "../speech";
import { READ_LABEL } from "../speech-reading";
import type { JobCut, VideoJob } from "../video-job";
import type { ChargeKind, PaidItem } from "./charges";
import type { StepEstimate } from "./estimate";
import { SPEAKING_SCENES } from "./group-names";
import type { CostPart } from "./parts";

const SEGMENT_STEP = "segment:";

export const segmentStep = (id: string) => `${SEGMENT_STEP}${id}`;

const SPEECH = "Nói";

export const segmentChargeKind = (s: Pick<JobSegment, "way">): ChargeKind =>
  isRead(s) ? "voice" : "speech";

const segmentUsd = (job: VideoJob, s: JobSegment) => segmentEstimateUsd(job, s) ?? 0;

const reusedOrFree = (s: JobSegment) => s.state === "done" && s.costUsd === undefined;

function inUse(cut: JobCut): PaidItem[] {
  return (cut.segments ?? []).flatMap((s): PaidItem[] =>
    s.costUsd === undefined
      ? []
      : [
          {
            step: segmentStep(s.id),
            kind: segmentChargeKind(s),
            usd: s.costUsd,
            billed: Boolean(s.costBilled),
            ...(s.requestId ? { requestId: s.requestId } : {}),
          },
        ],
  );
}

function steps(job: VideoJob): StepEstimate[] {
  return (job.segments ?? []).map((s, k) => {
    const asked = segmentAskedSec(job, s);
    return {
      key: segmentStep(s.id),
      group: SPEAKING_SCENES,
      label: `Đoạn ${k + 1} · ${isRead(s) ? READ_LABEL : SPEECH}`,
      quantity: asked ? `${asked} giây` : "",
      usd: reusedOrFree(s) ? 0 : segmentEstimateUsd(job, s),
    };
  });
}

const toMakeUsd = (job: VideoJob) =>
  (job.segments ?? [])
    .filter((s) => s.state !== "done" && s.state !== "rendering" && !s.swap && !requestKept(s))
    .reduce((n, s) => n + segmentUsd(job, s), 0);

const inFlightUsd = (job: VideoJob) =>
  (job.segments ?? [])
    .filter((s) => s.state === "rendering" && !s.resultUrl)
    .reduce((n, s) => n + segmentUsd(job, s), 0);

function stepLabel(step: string): string | null {
  if (!step.startsWith(SEGMENT_STEP)) return null;
  const line = /^line-(\d+)-/.exec(step.slice(SEGMENT_STEP.length))?.[1];
  return line ? `${SPEAKING_SCENES} câu ${line}` : SPEAKING_SCENES;
}

export const speechCost: CostPart = {
  inUse,
  steps,
  toMakeUsd,
  inFlightUsd,
  stepLabel,
};
