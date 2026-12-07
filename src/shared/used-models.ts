import { stillToPayUsd } from "./cost/estimate";
import { shotModelId } from "./model-requests";
import { KIND_LABEL, type ModelKind, modelName } from "./models";
import { isRead } from "./speech";
import { frameModelId, type JobFrame, madeByProvider, modelsOf, type VideoJob } from "./video-job";
import { isVoiceModelId, voiceModel } from "./voice-models";
import { SWAP_LABEL, SWAP_MODEL } from "./voice-swap";

export type UsedKind = ModelKind | "voice" | "swap";

export interface UsedModels {
  kind: UsedKind;
  label: string;
  names: string[];
}

const VOICE_LABEL = "Giọng nói";

const madeHere = (f: JobFrame) => Boolean(f.file) && f.source === "generated";

const distinct = (ids: readonly string[]) => [...new Set(ids)];

export function usedModels(job: VideoJob): UsedModels[] {
  const models = modelsOf(job);
  const done = (job.segments ?? []).filter((s) => s.state === "done");
  const ids: Record<UsedKind, string[]> = {
    image: job.frames.filter(madeHere).map((f) => frameModelId(job, f)),
    speech: done.filter((s) => !isRead(s)).map((s) => s.model ?? models.speech),
    motion: job.shots
      .filter((s) => s.state === "done" && madeByProvider(s) && !s.reused)
      .map((s) => shotModelId(job, s)),
    sound: (job.sounds ?? []).filter((s) => s.file).map((s) => s.model ?? models.sound),
    voice: [
      ...(job.voices ?? []).filter((v) => v.ready && !v.uploaded).flatMap((v) => v.model ?? []),
      ...done.filter(isRead).flatMap((s) => s.model ?? []),
    ],
    swap: done.some((s) => s.swap) ? [SWAP_MODEL.id] : [],
  };
  const nameOf = (kind: UsedKind, id: string) =>
    kind === "swap"
      ? SWAP_MODEL.name
      : kind === "voice"
        ? isVoiceModelId(id)
          ? voiceModel(id).name
          : id
        : modelName(kind, id);
  const labelOf = (kind: UsedKind) =>
    kind === "swap" ? SWAP_LABEL : kind === "voice" ? VOICE_LABEL : KIND_LABEL[kind];
  const kinds: UsedKind[] = ["image", "speech", "motion", "sound", "voice", "swap"];
  return kinds.flatMap((kind) => {
    const names = distinct(distinct(ids[kind]).map((id) => nameOf(kind, id)));
    return names.length ? [{ kind, label: labelOf(kind), names }] : [];
  });
}

export function costWithModel(job: VideoJob, kind: ModelKind, id: string): number | null {
  return stillToPayUsd({ ...job, models: { ...modelsOf(job), [kind]: id } });
}
