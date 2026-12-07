import { spokenTextUsd } from "./cost/rates";
import { splitTrailingCue } from "./cues";
import { isRead, type JobSegment, segmentSentOrMade } from "./speech";
import {
  isVoiceModelId,
  type MadeVoiceReading,
  UPLOADED_VOICE_READER,
  type VoiceModelId,
  voiceModel,
} from "./voice-models";
import { characterTraitsOf, type JobVoice, voiceOf } from "./voice-step";

export const READ_LABEL = "Lồng tiếng";

export const READ_PURPOSE = "speech-read";

export type Reader =
  | { kind: "made"; reading: MadeVoiceReading }
  | { kind: "uploaded"; model: VoiceModelId; sample: string };

type ReadableVoice = Pick<
  JobVoice,
  "uploaded" | "model" | "preset" | "text" | "character" | "file"
>;

export function readerOf(voice: ReadableVoice | undefined): Reader | null {
  if (!voice) return null;
  if (voice.uploaded) return { kind: "uploaded", model: UPLOADED_VOICE_READER, sample: voice.file };
  if (!isVoiceModelId(voice.model) || !voice.preset) return null;
  return {
    kind: "made",
    reading: {
      model: voice.model,
      preset: voice.preset,
      text: voice.text,
      character: characterTraitsOf(voice),
    },
  };
}

export const readerModel = (reader: Reader): VoiceModelId =>
  reader.kind === "made" ? reader.reading.model : reader.model;

export const canBeRead = (voice: ReadableVoice | undefined) => readerOf(voice) !== null;

export const readWords = (segment: Pick<JobSegment, "text">) =>
  splitTrailingCue(segment.text).words;

export const readingUsd = (model: VoiceModelId, segment: Pick<JobSegment, "text">) =>
  spokenTextUsd(voiceModel(model).endpoint, readWords(segment));

type VoicedJob = { voices?: JobVoice[] };

export function readingModelOf(job: VoicedJob, segment: JobSegment): VoiceModelId | null {
  if (isVoiceModelId(segment.model) && segmentSentOrMade(segment)) return segment.model;
  const reader = readerOf(voiceOf(job, segment.characterId));
  return reader ? readerModel(reader) : null;
}

export function readingEstimateUsd(job: VoicedJob, segment: JobSegment): number | null {
  const model = readingModelOf(job, segment);
  return model ? readingUsd(model, segment) : null;
}

export const voiceRedoable = (segment: JobSegment) =>
  (isRead(segment) || Boolean(segment.swap)) && segment.state === "done";
