import type { ClipRates } from "./cost/clip-rates";
import { splitTrailingCue } from "./cues";
import { type MishapKind, withMishaps } from "./mishaps";
import {
  MOTION_OF_A_STILL_MOMENT,
  PRODUCT_KEPT_IN_MOTION,
  plannedMotion,
  speechPrompt,
  withCleanFrame,
  withCorrection,
} from "./prompt-text";
import { isRead, type JobSegment, segmentSentOrMade, wantedSec } from "./speech";
import { readingEstimateUsd } from "./speech-reading";
import {
  frameFor,
  frameProducts,
  type JobShot,
  liveSeconds,
  motionChoice,
  segmentAnchor,
  speechChoice,
  type VideoJob,
} from "./video-job";
import {
  askedSec,
  modelsInTurn,
  motionSec,
  motionSide,
  promptFits,
  speechAskedSec,
  speechSide,
  speechUsd,
  type VideoModel,
  type VideoRole,
  videoModel,
} from "./video-models";
import { type JobVoice, voiceOf } from "./voice-step";
import { swapPrompt } from "./voice-swap";

export const KEYFRAME_SLOT = "{{keyframe}}";

function withProductKept(job: VideoJob, shot: JobShot, prompt: string): string {
  const frame = frameFor(job, shot);
  if (!frame || !frameProducts(job, frame).length || prompt.includes(PRODUCT_KEPT_IN_MOTION)) {
    return prompt;
  }
  return `${prompt} ${PRODUCT_KEPT_IN_MOTION}`;
}

export function motionPrompt(job: VideoJob, shot: JobShot): string {
  const planned = job.live?.plan.routes[shot.index]?.input?.prompt;
  const prompt = typeof planned === "string" && planned.trim() ? planned : MOTION_OF_A_STILL_MOMENT;
  return withCorrection(withProductKept(job, shot, prompt), shot.note);
}

export const motionBody = (job: VideoJob, shot: JobShot, model: VideoModel) =>
  withCleanFrame(
    motionSide(model).input({
      prompt: motionPrompt(job, shot),
      imageUrl: KEYFRAME_SLOT,
      seconds: motionSec(model, liveSeconds(job, shot)),
    }),
  );

const spokenDescriptionOf = (voice: JobVoice | undefined) =>
  !voice || voice.uploaded ? "" : voice.text;

export function segmentPrompt(job: VideoJob, segment: JobSegment, model: VideoModel): string {
  const ambient = job.plan?.seats.find((s) => s.characterId === segment.characterId)?.ambient;
  const shot = segment.speakerShot === null ? undefined : job.shots[segment.speakerShot];
  const route = shot && job.live?.plan.routes[shot.index];
  const motion = shot
    ? route
      ? (route.motion ?? plannedMotion(route.input?.prompt, false, ambient))
      : shot.visual
    : "";
  const { words, cue } = splitTrailingCue(segment.text);
  const frame = job.frames.find((f) => f.id === segment.frame);
  const prompt = speechPrompt({
    people: frame?.people ?? 1,
    words,
    cue,
    voice: spokenDescriptionOf(voiceOf(job, segment.characterId)),
    motion,
    ambient,
    pace: segment.pace,
    names: speechSide(model).names,
    showsProduct: Boolean(frame && frameProducts(job, frame).length),
  });
  return withCorrection(prompt, job.shots[segmentAnchor(segment)]?.note);
}

export const segmentSwapPrompt = (job: VideoJob, segment: JobSegment) =>
  swapPrompt(
    splitTrailingCue(segment.text).words,
    spokenDescriptionOf(voiceOf(job, segment.characterId)),
  );

export interface Attempt {
  model: VideoModel | null;
  longPrompt: string[];
}

function attempt(
  role: VideoRole,
  chosen: string,
  rejected: readonly string[],
  canTake: (model: VideoModel) => boolean,
  promptOf: (model: VideoModel) => string,
): Attempt {
  const longPrompt: string[] = [];
  for (const model of modelsInTurn(role, chosen)) {
    if (rejected.includes(model.id) || !canTake(model)) continue;
    if (promptFits(model, promptOf(model))) return { model, longPrompt };
    longPrompt.push(model.id);
  }
  return { model: null, longPrompt };
}

export function motionAttempt(job: VideoJob, shot: JobShot): Attempt {
  if (shot.model) return { model: videoModel(shot.model), longPrompt: [] };
  const chosen = motionChoice(job, shot);
  const rejected = shot.rejectedModels ?? [];
  const promptOf = (model: VideoModel) => String(motionBody(job, shot, model).prompt ?? "");
  const shotSec = liveSeconds(job, shot);
  const covering = attempt(
    "motion",
    chosen,
    rejected,
    (model) => askedSec(model, shotSec) !== null,
    promptOf,
  );
  if (covering.model) return covering;
  return attempt("motion", chosen, rejected, () => true, promptOf);
}

export function speechAttempt(job: VideoJob, segment: JobSegment): Attempt {
  const wanted = wantedSec(segment);
  return attempt(
    "speech",
    speechChoice(job, segment),
    segment.rejectedModels ?? [],
    (model) => speechAskedSec(model, wanted) !== null,
    (model) => segmentPrompt(job, segment, model),
  );
}

export const shotModelOf = (job: VideoJob, shot: JobShot): VideoModel | null =>
  motionAttempt(job, shot).model;

export const shotModelId = (job: VideoJob, shot: JobShot): string =>
  shotModelOf(job, shot)?.id ?? motionChoice(job, shot);

export function shotAskedSec(job: VideoJob, shot: JobShot): number | null {
  const model = shotModelOf(job, shot);
  return model ? motionSec(model, liveSeconds(job, shot)) : null;
}

export function segmentModelOf(job: VideoJob, segment: JobSegment): VideoModel | null {
  if (isRead(segment)) return null;
  if (segment.model && segmentSentOrMade(segment)) return videoModel(segment.model);
  return speechAttempt(job, segment).model;
}

export function segmentAskedSec(job: VideoJob, segment: JobSegment): number | null {
  if (segment.seconds && segmentSentOrMade(segment)) return segment.seconds;
  const model = segmentModelOf(job, segment);
  return model ? speechAskedSec(model, wantedSec(segment)) : null;
}

export function segmentEstimateUsd(
  job: VideoJob,
  segment: JobSegment,
  rates: ClipRates,
): number | null {
  if (isRead(segment)) return readingEstimateUsd(job, segment);
  const model = segmentModelOf(job, segment);
  const asked = segmentAskedSec(job, segment);
  return model && asked ? speechUsd(model, asked, rates) : null;
}

export function withModelsPassedOver<
  T extends { rejectedModels?: string[]; mishaps?: JobShot["mishaps"] },
>(item: T, models: readonly string[], why: MishapKind, at: string): T {
  return models.reduce(
    (next, model) => ({
      ...withMishaps(next, [why], at, model),
      rejectedModels: [...new Set([...(next.rejectedModels ?? []), model])],
    }),
    item,
  );
}
