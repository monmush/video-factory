import { segmentAskedSec, segmentModelOf } from "../model-requests";
import { isRead, type JobSegment, requestKept } from "../speech";
import type { JobCut, VideoJob } from "../video-job";
import { swapsVoice } from "../video-models";
import { SWAP_LABEL, swapping, swapSentSec } from "../voice-swap";
import type { PaidItem } from "./charges";
import type { StepEstimate } from "./estimate";
import type { CostPart } from "./parts";
import { voiceSwapUsd } from "./rates";

const SWAP_STEP = "swap:";

export const swapStep = (id: string) => `${SWAP_STEP}${id}`;

const VOICE_SAMPLE_SEC_BEFORE_IT_IS_SENT_UNMEASURED = 12;

export function swapsTheVoice(job: VideoJob, s: JobSegment): boolean {
  if (swapping(s)) return true;
  if (isRead(s)) return false;
  const model = segmentModelOf(job, s);
  return Boolean(model && swapsVoice(model));
}

const clipSecOf = (job: VideoJob, s: JobSegment) =>
  s.swap?.own.clipSec ?? segmentAskedSec(job, s) ?? 0;

export function swapEstimateUsd(job: VideoJob, s: JobSegment): number {
  const clip = swapSentSec(clipSecOf(job, s));
  const sample = s.swap?.sampleSec ?? VOICE_SAMPLE_SEC_BEFORE_IT_IS_SENT_UNMEASURED;
  return voiceSwapUsd({ clip, sample, result: clip });
}

const madeWithoutCharge = (s: JobSegment) =>
  s.swap?.state === "done" && s.swap.costUsd === undefined;

const sentOrMade = (s: JobSegment) =>
  s.swap?.state === "rendering" ||
  s.swap?.state === "done" ||
  Boolean(s.swap && requestKept(s.swap));

function inUse(cut: JobCut): PaidItem[] {
  return (cut.segments ?? []).flatMap((s): PaidItem[] =>
    s.swap?.costUsd === undefined
      ? []
      : [
          {
            step: swapStep(s.id),
            kind: "voice",
            usd: s.swap.costUsd,
            billed: Boolean(s.swap.costBilled),
            ...(s.swap.requestId ? { requestId: s.swap.requestId } : {}),
          },
        ],
  );
}

function steps(job: VideoJob): StepEstimate[] {
  return (job.segments ?? []).flatMap((s, k): StepEstimate[] => {
    if (!swapsTheVoice(job, s)) return [];
    const asked = segmentAskedSec(job, s);
    return [
      {
        key: swapStep(s.id),
        group: SWAP_LABEL,
        label: `Đoạn ${k + 1} · ${SWAP_LABEL}`,
        quantity: asked ? `${asked} giây` : "",
        usd: madeWithoutCharge(s) ? 0 : swapEstimateUsd(job, s),
      },
    ];
  });
}

const toMakeUsd = (job: VideoJob) =>
  (job.segments ?? [])
    .filter((s) => swapsTheVoice(job, s) && !sentOrMade(s))
    .reduce((n, s) => n + swapEstimateUsd(job, s), 0);

const inFlightUsd = (job: VideoJob) =>
  (job.segments ?? [])
    .filter((s) => s.swap?.state === "rendering" && s.swap.requestId && !s.swap.resultUrl)
    .reduce((n, s) => n + swapEstimateUsd(job, s), 0);

function stepLabel(step: string): string | null {
  if (!step.startsWith(SWAP_STEP)) return null;
  const line = /^line-(\d+)-/.exec(step.slice(SWAP_STEP.length))?.[1];
  return line ? `${SWAP_LABEL} câu ${line}` : SWAP_LABEL;
}

export const swapCost: CostPart = {
  inUse,
  steps,
  toMakeUsd,
  inFlightUsd,
  stepLabel,
};
