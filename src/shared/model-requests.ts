import { splitTrailingCue } from "./cues";
import { withMishaps } from "./mishaps";
import {
  MOTION_OF_A_STILL_MOMENT,
  plannedMotion,
  speechPrompt,
  withCleanFrame,
  withCorrection,
} from "./prompt-text";
import { type JobSegment, wantedSec } from "./speech";
import {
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
  speechSide,
  type VideoModel,
  type VideoRole,
  videoModel,
} from "./video-models";
import { type JobVoice, voiceOf } from "./voice-step";

export const KEYFRAME_SLOT = "{{keyframe}}";

export function motionPrompt(job: VideoJob, shot: JobShot): string {
  const planned = job.live?.plan.routes[shot.index]?.input?.prompt;
  const prompt = typeof planned === "string" && planned.trim() ? planned : MOTION_OF_A_STILL_MOMENT;
  return withCorrection(prompt, shot.note);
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
  const prompt = speechPrompt({
    people: job.frames.find((f) => f.id === segment.frame)?.people ?? 1,
    words,
    cue,
    voice: spokenDescriptionOf(voiceOf(job, segment.characterId)),
    motion,
    ambient,
    pace: segment.pace,
    names: speechSide(model).names,
  });
  return withCorrection(prompt, job.shots[segmentAnchor(segment)]?.note);
}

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
  return attempt(
    "motion",
    motionChoice(job, shot),
    shot.rejectedModels ?? [],
    () => true,
    (model) => String(motionBody(job, shot, model).prompt ?? ""),
  );
}

export function speechAttempt(job: VideoJob, segment: JobSegment): Attempt {
  const wanted = wantedSec(segment);
  return attempt(
    "speech",
    speechChoice(job, segment),
    segment.rejectedModels ?? [],
    (model) => askedSec(model, wanted) !== null,
    (model) => segmentPrompt(job, segment, model),
  );
}

export function withLongPrompts<
  T extends { rejectedModels?: string[]; mishaps?: JobShot["mishaps"] },
>(item: T, longPrompt: readonly string[], at: string): T {
  return longPrompt.reduce(
    (next, model) => ({
      ...withMishaps(next, ["long-prompt"], at, model),
      rejectedModels: [...new Set([...(next.rejectedModels ?? []), model])],
    }),
    item,
  );
}
