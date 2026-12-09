import { type MishapKind, withMishaps } from "./mishaps";
import type { CancelAsked } from "./request-deadline";
import {
  isRead,
  type JobSegment,
  requestKept,
  type SegmentState,
  type SpeechBounds,
  speechCutOff,
  spokenAt,
  triedOnceMore,
} from "./speech";
import { SWAP_CLIP_MIN_SEC, swapsVoice, videoModel } from "./video-models";

export const SWAP_PURPOSE = "voice-swap";

export const SWAP_LABEL = "Thay giọng";

export const SWAP_MODEL = { id: "seed-audio-1-5", name: "Seed Audio 1.5" } as const;

export const VOICE_RUNS_PAST_THE_LIPS_SEC = 1.5;

export const swapSentSec = (clipSec: number) => Math.max(clipSec, SWAP_CLIP_MIN_SEC);

export const clipHeldForTheSwap = (clipSec: number) => clipSec < SWAP_CLIP_MIN_SEC;

export interface SpokenTake {
  clip: string;
  clipSec: number;
  speech: SpeechBounds;
}

export interface VoiceSwap {
  state: SegmentState;
  own: SpokenTake;
  requestId?: string;
  lastTryOf?: string;
  submittedAt?: string;
  sending?: string;
  cancelAsked?: CancelAsked;
  resultUrl?: string;
  sampleSec?: number;
  costUsd?: number | null;
  costBilled?: boolean;
  busyAnswers?: number;
  retried: boolean;
  failures: number;
  lipsRedone?: true;
  error?: string;
}

export type SwappingSegment = JobSegment & { swap: VoiceSwap };

export const swapping = (seg: JobSegment): seg is SwappingSegment => Boolean(seg.swap);

export const clipSwapsVoice = (seg: Pick<JobSegment, "way" | "model">) =>
  !isRead(seg) && Boolean(seg.model) && swapsVoice(videoModel(seg.model));

const freshSwap = (own: SpokenTake): VoiceSwap => ({
  state: "queued",
  own,
  retried: false,
  failures: 0,
});

const withoutClip = (seg: JobSegment): JobSegment => ({
  ...seg,
  clip: undefined,
  clipSec: undefined,
  speech: undefined,
  rate: undefined,
});

export function swapStarted(kept: JobSegment): JobSegment {
  if (!kept.clip || !kept.clipSec || !kept.speech) return kept;
  const own = { clip: kept.clip, clipSec: kept.clipSec, speech: kept.speech };
  return { ...withoutClip(kept), state: "rendering", swap: freshSwap(own) };
}

const clearedSwapRequest = (swap: VoiceSwap): VoiceSwap => ({
  ...swap,
  requestId: undefined,
  submittedAt: undefined,
  sending: undefined,
  resultUrl: undefined,
  busyAnswers: undefined,
});

const withSwap = (seg: SwappingSegment, swap: VoiceSwap): JobSegment => ({ ...seg, swap });

export function swapAttemptFailed(seg: SwappingSegment, message: string): JobSegment {
  const base = { ...clearedSwapRequest(seg.swap), failures: seg.swap.failures + 1 };
  if (!seg.swap.retried) {
    return withSwap(seg, { ...base, state: "queued", retried: true, error: undefined });
  }
  return {
    ...seg,
    state: "failed",
    error: message,
    swap: { ...base, state: "failed", error: message },
  };
}

export function swapLocalWorkFailed(seg: SwappingSegment, message: string): JobSegment {
  const failures = seg.swap.failures + 1;
  if (!seg.swap.retried) return withSwap(seg, { ...seg.swap, failures, retried: true });
  return {
    ...seg,
    state: "failed",
    error: message,
    swap: { ...seg.swap, failures, state: "failed", error: message },
  };
}

export const swapGaveUp = (seg: SwappingSegment, message: string): JobSegment => ({
  ...seg,
  state: "failed",
  error: message,
  swap: {
    ...clearedSwapRequest(seg.swap),
    failures: seg.swap.failures + 1,
    state: "failed",
    error: message,
  },
});

export const swapFailed = (seg: JobSegment): seg is SwappingSegment =>
  seg.state === "failed" && seg.swap?.state === "failed";

const swapAgain = (swap: VoiceSwap): VoiceSwap =>
  requestKept(swap)
    ? { ...triedOnceMore(swap), state: "rendering" }
    : { ...clearedSwapRequest(swap), state: "queued", retried: false, error: undefined };

export const swapRetried = (seg: SwappingSegment): JobSegment => ({
  ...seg,
  state: "rendering",
  error: undefined,
  swap: swapAgain(seg.swap),
});

export const swapWithdrawn = (seg: SwappingSegment, state: "queued" | "stopped"): JobSegment =>
  withSwap(seg, { ...clearedSwapRequest(seg.swap), state });

export const swapStopped = (seg: JobSegment): JobSegment =>
  swapping(seg) && seg.swap.state === "queued"
    ? withSwap(seg, { ...seg.swap, state: "stopped" })
    : seg;

export const swapResumed = (seg: JobSegment): JobSegment =>
  swapping(seg) && seg.swap.state === "stopped"
    ? withSwap(seg, { ...seg.swap, state: "queued", retried: false, error: undefined })
    : seg;

export const swapInFlight = (seg: JobSegment): seg is SwappingSegment =>
  swapping(seg) && seg.swap.state === "rendering" && Boolean(seg.swap.requestId);

export const swapToSend = (seg: JobSegment): seg is SwappingSegment =>
  swapping(seg) && seg.swap.state === "queued" && !seg.swap.requestId;

const SWAP_KINDS: readonly MishapKind[] = ["lips", "lips-kept"];

export function swapRemade(seg: SwappingSegment): JobSegment {
  return {
    ...withoutClip(seg),
    state: "rendering",
    error: undefined,
    mishaps: (seg.mishaps ?? []).filter(
      (m) => m.model !== SWAP_MODEL.id && !SWAP_KINDS.includes(m.kind),
    ),
    swap: { ...freshSwap(seg.swap.own), sampleSec: seg.swap.sampleSec },
  };
}

export const runsPastTheLips = (own: SpeechBounds, heard: SpeechBounds, clipSec: number) =>
  heard.end - own.end > VOICE_RUNS_PAST_THE_LIPS_SEC || speechCutOff(heard, clipSec);

export function swapJudged(
  seg: SwappingSegment,
  heard: SpokenTake,
  redoAs: "queued" | "stopped",
  at: string,
): JobSegment {
  const past = runsPastTheLips(seg.swap.own.speech, heard.speech, heard.clipSec);
  if (past && !seg.swap.lipsRedone) {
    return {
      ...withMishaps(seg, ["lips"], at, SWAP_MODEL.id),
      swap: {
        ...clearedSwapRequest(seg.swap),
        costUsd: undefined,
        costBilled: undefined,
        state: redoAs,
        lipsRedone: true,
      },
    };
  }
  const kept: JobSegment = {
    ...seg,
    state: "done",
    clip: heard.clip,
    clipSec: heard.clipSec,
    ...spokenAt(seg, heard.speech),
    swap: { ...seg.swap, state: "done" },
  };
  return past ? withMishaps(kept, ["lips-kept"], at, SWAP_MODEL.id) : kept;
}

const quoted = (text: string) => text.replace(/"/g, "'").replace(/\s+/g, " ").trim();

export function swapPrompt(words: string, voice: string): string {
  const described = quoted(voice).replace(/[.\s]+$/, "");
  return [
    `The speaker says in Vietnamese: "${quoted(words)}".`,
    `They are the only speaker and use the voice of reference audio 1${described ? `: ${described}` : ""},`,
    "at the pace of their lips in the video.",
  ].join(" ");
}

export const swapInput = (videoUrl: string, sampleUrl: string, prompt: string) => ({
  video_url: videoUrl,
  audio_urls: [sampleUrl],
  prompt,
  output_format: "mp3",
});
