import { stillToPayUsd } from "./cost/estimate";
import { shotModelId } from "./model-requests";
import { KIND_LABEL, type ModelKind, modelName } from "./models";
import { frameModelId, type JobFrame, madeByProvider, modelsOf, type VideoJob } from "./video-job";
import { isVoiceModelId, voiceModel } from "./voice-models";

export type UsedKind = ModelKind | "voice";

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
  const ids: Record<UsedKind, string[]> = {
    image: job.frames.filter(madeHere).map((f) => frameModelId(job, f)),
    speech: (job.segments ?? [])
      .filter((s) => s.state === "done")
      .map((s) => s.model ?? models.speech),
    motion: job.shots
      .filter((s) => s.state === "done" && madeByProvider(s) && !s.reused)
      .map((s) => shotModelId(job, s)),
    sound: (job.sounds ?? []).filter((s) => s.file).map((s) => s.model ?? models.sound),
    voice: (job.voices ?? []).filter((v) => v.ready && !v.uploaded).flatMap((v) => v.model ?? []),
  };
  const nameOf = (kind: UsedKind, id: string) =>
    kind === "voice" ? (isVoiceModelId(id) ? voiceModel(id).name : id) : modelName(kind, id);
  const kinds: UsedKind[] = ["image", "speech", "motion", "sound", "voice"];
  return kinds.flatMap((kind) => {
    const names = distinct(distinct(ids[kind]).map((id) => nameOf(kind, id)));
    return names.length
      ? [{ kind, label: kind === "voice" ? VOICE_LABEL : KIND_LABEL[kind], names }]
      : [];
  });
}

export function costWithModel(job: VideoJob, kind: ModelKind, id: string): number | null {
  return stillToPayUsd({ ...job, models: { ...modelsOf(job), [kind]: id } });
}
