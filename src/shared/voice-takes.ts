import type { Asset, VoiceTake } from "./ipc";
import {
  cleanSpoken,
  DEFAULT_VOICE_MODEL,
  isVoiceModelId,
  MAX_VOICE_VARIANT,
  type VoiceModelId,
} from "./voice-models";
import type { VoiceChoice } from "./voice-step";
import { cleanVoiceText, isUploadedSample, type VoiceTraits, voiceKey } from "./voices";

const MAX_PRESET_CHARS = 60;

const MADE_SAMPLE = /^[0-9a-f]{64}\.mp3$/;

export const isMadeSample = (name: string) => MADE_SAMPLE.test(name);

export const isVoiceSampleFile = (name: unknown): name is string =>
  typeof name === "string" && (isMadeSample(name) || isUploadedSample(name));

export const isVoiceVariant = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_VOICE_VARIANT;

const fileFitsSource = (file: string, source: unknown) =>
  (source === "made" && isMadeSample(file)) || (source === "upload" && isUploadedSample(file));

function cleanTake(raw: unknown): VoiceTake | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.file !== "string" || !fileFitsSource(r.file, r.source)) return null;
  if (typeof r.at !== "string" || Number.isNaN(Date.parse(r.at))) return null;
  const take: VoiceTake = { file: r.file, source: r.source as VoiceTake["source"], at: r.at };
  if (isVoiceModelId(r.model)) take.model = r.model;
  if (typeof r.preset === "string") take.preset = r.preset.slice(0, MAX_PRESET_CHARS);
  if (isVoiceVariant(r.variant)) take.variant = r.variant;
  if (typeof r.text === "string" && cleanVoiceText(r.text)) take.text = cleanVoiceText(r.text);
  if (typeof r.spoken === "string") take.spoken = cleanSpoken(r.spoken);
  const cost = r.costUsd;
  if (cost === null || (typeof cost === "number" && Number.isFinite(cost) && cost >= 0)) {
    take.costUsd = cost;
  }
  if (typeof r.costBilled === "boolean") take.costBilled = r.costBilled;
  return take;
}

export function cleanTakes(raw: unknown): VoiceTake[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const takes: VoiceTake[] = [];
  for (const entry of raw) {
    const take = cleanTake(entry);
    if (!take || seen.has(take.file)) continue;
    seen.add(take.file);
    takes.push(take);
  }
  return takes;
}

export function nextVariant(takes: readonly VoiceTake[], model: VoiceModelId): number {
  const made = takes.filter((t) => t.source === "made" && t.model === model);
  if (!made.length) return 0;
  return Math.max(...made.map((t) => t.variant ?? 0)) + 1;
}

export interface VoiceTakes {
  takes: VoiceTake[];
  inUse: string | null;
}

export function voiceTakesOf(
  character: Pick<Asset, "voiceSample" | "voiceTakes" | "updatedAt"> | undefined,
): VoiceTakes {
  const takes = character?.voiceTakes ?? [];
  const inUse = character?.voiceSample ?? null;
  const untrackedUpload =
    character && inUse && isUploadedSample(inUse) && !takes.some((t) => t.file === inUse);
  if (!untrackedUpload) return { takes, inUse };
  const upload: VoiceTake = { file: inUse, source: "upload", at: character.updatedAt };
  return { takes: [upload, ...takes], inUse };
}

export function withoutTake(
  takes: readonly VoiceTake[],
  inUse: string | null,
  file: string,
  playable: (file: string) => boolean = () => true,
): VoiceTakes {
  const left = takes.filter((t) => t.file !== file);
  if (inUse !== file) return { takes: left, inUse };
  const newest = left
    .filter((t) => playable(t.file))
    .reduce<VoiceTake | null>(
      (best, t) => (!best || Date.parse(t.at) > Date.parse(best.at) ? t : best),
      null,
    );
  return { takes: left, inUse: newest?.file ?? null };
}

export function pinnedVoiceChoice(
  character: Pick<Asset, "id" | "voiceSample" | "voiceTakes">,
  text: string,
  traits: VoiceTraits,
): VoiceChoice | null {
  const file = character.voiceSample;
  if (!isVoiceSampleFile(file)) return null;
  const base = { characterId: character.id, character: traits, file, ready: true };
  if (isUploadedSample(file)) return { ...base, text, uploaded: true };
  const take = character.voiceTakes?.find((t) => t.file === file);
  const preset = take?.model && take.preset ? { preset: take.preset } : {};
  return {
    ...base,
    text: take?.text || text,
    model: take?.model ?? DEFAULT_VOICE_MODEL,
    ...preset,
  };
}

const madeTheAutomaticWay = (take: VoiceTake) =>
  take.source === "made" &&
  (take.model ?? DEFAULT_VOICE_MODEL) === DEFAULT_VOICE_MODEL &&
  (take.variant ?? 0) === 0 &&
  take.spoken === undefined &&
  take.costUsd === undefined;

export function sameVoiceKey(
  character: Pick<Asset, "voiceSample" | "voiceTakes">,
  voiceText: string,
): string {
  const file = character.voiceSample;
  if (!file) return voiceKey(voiceText);
  const take = character.voiceTakes?.find((t) => t.file === file);
  return take && madeTheAutomaticWay(take) ? voiceKey(take.text ?? voiceText) : `sample:${file}`;
}
