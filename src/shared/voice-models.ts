import { spokenTextUsd } from "./cost/rates";
import { BASE_VOICES, presetOf, VOICE_PREVIEW_TEXT, voiceStyle } from "./voice-request";
import type { VoiceGender, VoiceTraits } from "./voices";

export const VOICE_MODEL_IDS = [
  "gemini-flash",
  "gemini-flash-lite",
  "eleven-v4",
  "eleven-v4-turbo",
  "minimax-hd",
  "minimax-turbo",
  "xai",
  "heygen",
  "heygen-turbo",
] as const;

export type VoiceModelId = (typeof VOICE_MODEL_IDS)[number];

export type VoiceModelGroup = "described" | "preset";

type Family = "gemini" | "eleven" | "minimax" | "xai" | "heygen";

export interface VoiceModel {
  id: VoiceModelId;
  name: string;
  endpoint: string;
  group: VoiceModelGroup;
  family: Family;
}

export const VOICE_MODELS: readonly VoiceModel[] = [
  {
    id: "gemini-flash",
    name: "Gemini 3.8 Flash TTS",
    endpoint: "google/gemini-3.8-flash-tts",
    group: "described",
    family: "gemini",
  },
  {
    id: "gemini-flash-lite",
    name: "Gemini 3.8 Flash Lite TTS",
    endpoint: "google/gemini-3.8-flash-lite-tts",
    group: "described",
    family: "gemini",
  },
  {
    id: "eleven-v4",
    name: "Eleven v4",
    endpoint: "elevenlabs/tts/eleven-v4",
    group: "preset",
    family: "eleven",
  },
  {
    id: "eleven-v4-turbo",
    name: "Eleven v4 Turbo",
    endpoint: "elevenlabs/tts/eleven-v4-turbo",
    group: "preset",
    family: "eleven",
  },
  {
    id: "minimax-hd",
    name: "MiniMax Speech 2.8 HD",
    endpoint: "fal-ai/minimax/speech-2.8-hd",
    group: "preset",
    family: "minimax",
  },
  {
    id: "minimax-turbo",
    name: "MiniMax Speech 2.8 Turbo",
    endpoint: "fal-ai/minimax/speech-2.8-turbo",
    group: "preset",
    family: "minimax",
  },
  { id: "xai", name: "xAI TTS", endpoint: "xai/tts/v1", group: "preset", family: "xai" },
  {
    id: "heygen",
    name: "HeyGen Voice",
    endpoint: "heygen/heygen-voice",
    group: "preset",
    family: "heygen",
  },
  {
    id: "heygen-turbo",
    name: "HeyGen Voice Turbo",
    endpoint: "heygen/heygen-voice/turbo",
    group: "preset",
    family: "heygen",
  },
];

export const DEFAULT_VOICE_MODEL: VoiceModelId = "gemini-flash";

export const RECOMMENDED_VOICE_MODELS: readonly VoiceModelId[] = ["gemini-flash", "eleven-v4"];

export const UPLOADED_VOICE_READER: VoiceModelId = "heygen";

export const isVoiceModelId = (id: unknown): id is VoiceModelId =>
  VOICE_MODEL_IDS.includes(id as VoiceModelId);

export const voiceModel = (id: VoiceModelId): VoiceModel =>
  VOICE_MODELS.find((m) => m.id === id) as VoiceModel;

const PRESETS: Record<Family, Record<VoiceGender, readonly string[]>> = {
  gemini: BASE_VOICES,
  eleven: {
    female: [
      "Aria",
      "Sarah",
      "Laura",
      "Charlotte",
      "Alice",
      "Matilda",
      "Jessica",
      "Lily",
      "Rachel",
    ],
    male: [
      "Roger",
      "Charlie",
      "George",
      "Callum",
      "Liam",
      "Will",
      "Eric",
      "Chris",
      "Brian",
      "Daniel",
      "Bill",
    ],
  },
  minimax: {
    female: [
      "Wise_Woman",
      "Inspirational_girl",
      "Calm_Woman",
      "Lively_Girl",
      "Lovely_Girl",
      "Abbess",
      "Sweet_Girl_2",
      "Exuberant_Girl",
    ],
    male: [
      "Deep_Voice_Man",
      "Casual_Guy",
      "Patient_Man",
      "Young_Knight",
      "Determined_Man",
      "Decent_Boy",
      "Imposing_Manner",
      "Elegant_Man",
    ],
  },
  xai: { female: ["eve", "ara"], male: ["leo", "rex"] },
  heygen: {
    female: [
      "Nadine",
      "Tabitha",
      "Elowen",
      "Jocelyn",
      "Marielle",
      "Corinne",
      "Noelle",
      "Iona",
      "Cecily",
      "Felicity",
      "Meredith",
      "Sabrina",
    ],
    male: [
      "Jonah",
      "Soren",
      "Vincent",
      "Lucian",
      "Kieran",
      "Hugh",
      "Bram",
      "Ewan",
      "Simon",
      "Weston",
      "Gareth",
      "Rory",
    ],
  },
};

export const presetPool = (id: VoiceModelId, gender: VoiceGender) =>
  PRESETS[voiceModel(id).family][gender];

export const MAX_SPOKEN_CHARS = 200;
export const MIN_SPOKEN_CHARS = 20;
export const MAX_VOICE_VARIANT = 999;

export function cleanSpoken(text: string | undefined): string {
  const collapsed = (text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  const limited = [...collapsed].slice(0, MAX_SPOKEN_CHARS).join("").trim();
  return [...limited].length < MIN_SPOKEN_CHARS ? VOICE_PREVIEW_TEXT : limited;
}

export const isDefaultSpoken = (spoken: string) => cleanSpoken(spoken) === VOICE_PREVIEW_TEXT;

export const voiceSampleUsd = (id: VoiceModelId, spoken: string) =>
  spokenTextUsd(voiceModel(id).endpoint, spoken);

export interface VoiceAsk {
  text: string;
  character: VoiceTraits;
  model: VoiceModelId;
  spoken: string;
  variant: number;
}

export interface VoicePlan {
  model: VoiceModel;
  text: string;
  preset: string;
  spoken: string;
  input: Record<string, unknown>;
  identity: string;
}

function inputFor(family: Family, spoken: string, preset: string, instructions: string) {
  switch (family) {
    case "gemini":
      return { prompt: spoken, voice: preset, style_instructions: instructions };
    case "eleven":
      return { text: spoken, voice: preset, language_code: "vi" };
    case "minimax":
      return {
        prompt: spoken,
        voice_setting: { voice_id: preset },
        language_boost: "Vietnamese",
        output_format: "url",
      };
    case "xai":
    case "heygen":
      return { text: spoken, voice: preset, language: "vi" };
  }
}

export function voicePlan(ask: VoiceAsk): VoicePlan {
  const model = voiceModel(ask.model);
  const style = voiceStyle(ask.text, ask.character);
  const spoken = cleanSpoken(ask.spoken);
  const preset = presetOf(PRESETS[model.family][style.gender], style.text, ask.variant);
  const identity = [
    model.endpoint,
    preset,
    style.instructions,
    ...(spoken === VOICE_PREVIEW_TEXT ? [] : [spoken]),
    ...(ask.variant > 0 ? [`variant ${ask.variant}`] : []),
  ].join("\n");
  return {
    model,
    text: style.text,
    preset,
    spoken,
    input: inputFor(model.family, spoken, preset, style.instructions),
    identity,
  };
}

export interface MadeVoiceReading {
  model: VoiceModelId;
  preset: string;
  text: string;
  character: VoiceTraits;
}

export function madeVoiceReadingInput(
  reading: MadeVoiceReading,
  words: string,
): Record<string, unknown> {
  const style = voiceStyle(reading.text, reading.character);
  return inputFor(voiceModel(reading.model).family, words, reading.preset, style.instructions);
}

export const uploadedVoiceReadingInput = (words: string, sampleUrl: string) => ({
  text: words,
  language: "vi",
  reference_audio_url: sampleUrl,
});

export const automaticVoiceAsk = (text: string, character: VoiceTraits): VoiceAsk => ({
  text,
  character,
  model: DEFAULT_VOICE_MODEL,
  spoken: VOICE_PREVIEW_TEXT,
  variant: 0,
});
