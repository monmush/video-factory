import type { JobCut, VideoJob } from "../video-job";
import type { PaidItem } from "./charges";
import type { ClipRates } from "./clip-rates";
import type { StepEstimate } from "./estimate";
import { placePictureCost } from "./place-picture-cost";
import { speechCost } from "./speech-cost";
import { swapCost } from "./swap-cost";
import { voiceCost } from "./voice-cost";

export interface CostPart {
  inUse: (cut: JobCut) => PaidItem[];
  steps: (job: VideoJob, rates: ClipRates) => StepEstimate[];
  toMakeUsd: (job: VideoJob, rates: ClipRates) => number;
  inFlightUsd: (job: VideoJob, rates: ClipRates) => number;
  stepLabel: (step: string) => string | null;
}

export const COST_PARTS: readonly CostPart[] = [voiceCost, speechCost, swapCost, placePictureCost];
