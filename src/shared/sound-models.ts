import { SOUND_EFFECT_USD_PER_SEC } from "./cost/rates";

export interface SoundRequest {
  text: string;
  seconds: number;
  loop: boolean;
}

export type SoundPrice = { usdPerSec: number } | { usdPerClip: number };

export interface SoundModel {
  id: string;
  name: string;
  endpoint: string;
  price: SoundPrice;
  priceVerified: boolean;
  givesMp3: boolean;
  input: (r: SoundRequest) => Record<string, unknown>;
}

const STABLE_AUDIO_LONGEST_SEC = 190;

export const SOUND_MODELS = [
  {
    id: "sound-effects-v3",
    name: "Sound Effects v3",
    endpoint: "elevenlabs/sound-effects/v3",
    price: { usdPerSec: SOUND_EFFECT_USD_PER_SEC },
    priceVerified: true,
    givesMp3: true,
    input: (r: SoundRequest) => ({
      text: r.text,
      duration_seconds: r.seconds,
      loop: r.loop,
      output_format: "mp3_44100_128",
    }),
  },
  {
    id: "stable-audio-2-5",
    name: "Stable Audio 2.5",
    endpoint: "fal-ai/stable-audio-25/text-to-audio",
    price: { usdPerClip: 0.2 },
    priceVerified: false,
    givesMp3: false,
    input: (r: SoundRequest) => ({
      prompt: r.text,
      seconds_total: Math.min(STABLE_AUDIO_LONGEST_SEC, Math.max(1, Math.ceil(r.seconds - 1e-9))),
    }),
  },
] as const satisfies readonly SoundModel[];

export type SoundModelId = (typeof SOUND_MODELS)[number]["id"];

export const AUTO_SOUND_MODEL: SoundModelId = "sound-effects-v3";

const byId = new Map<string, SoundModel>(SOUND_MODELS.map((m) => [m.id, m]));

export const isSoundModelId = (id: unknown): id is SoundModelId =>
  typeof id === "string" && byId.has(id);

export const soundModel = (id?: string | null): SoundModel =>
  byId.get(id ?? "") ?? (byId.get(AUTO_SOUND_MODEL) as SoundModel);

export const soundUsd = (model: SoundModel, seconds: number) =>
  "usdPerClip" in model.price ? model.price.usdPerClip : seconds * model.price.usdPerSec;
