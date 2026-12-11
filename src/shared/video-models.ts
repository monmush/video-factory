import { type ClipRates, clipUsdPerSec } from "./cost/clip-rates";
import { VIDEO_USD_PER_SEC, VOICE_SWAP_USD_PER_CLIP_SEC } from "./cost/rates";
import type { Grouped } from "./model-groups";

export interface VideoRequest {
  prompt: string;
  imageUrl: string;
  seconds: number;
}

export interface SpeechRequest extends VideoRequest {
  voiceUrl: string;
}

export type VideoRole = "speech" | "motion";

export type Lengths = { min: number; max: number } | { values: readonly number[] };

export interface InputNames {
  image: string;
  audio?: string;
}

interface SpeechSideBase {
  endpoint: string;
  usdPerSec: number;
  voiceSec: { min: number; max: number };
  names: InputNames;
}

export interface SampledSpeechSide extends SpeechSideBase {
  swapsVoice?: false;
  input: (r: SpeechRequest) => Record<string, unknown>;
}

export interface SwappedSpeechSide extends SpeechSideBase {
  swapsVoice: true;
  input: (r: VideoRequest) => Record<string, unknown>;
}

export type SpeechSide = SampledSpeechSide | SwappedSpeechSide;

export interface MotionSide {
  endpoint: string;
  usdPerSec: number;
  input: (r: VideoRequest) => Record<string, unknown>;
}

export interface PromptLimit {
  chars?: number;
  bytes?: number;
}

export interface VideoModel extends Grouped {
  id: string;
  name: string;
  lengths: Lengths;
  encodeSec: (seconds: number) => number | string;
  runsLongerSec?: number;
  promptLimit?: PromptLimit;
  speech?: SpeechSide;
  motion?: MotionSide;
}

const VERTICAL = "9:16";
const HD = "720p";

const whole = (seconds: number) => seconds;
const asText = (seconds: number) => String(seconds);
const withS = (seconds: number) => `${seconds}s`;

const NUMBERED: InputNames = { image: "Image 1", audio: "Audio 1" };
const TAGGED: InputNames = { image: "@Image1", audio: "@Audio1" };
const VIDU_NAMES: InputNames = { image: "[@reference_image_1]", audio: "[reference_audio_1]" };
const START_FRAME: InputNames = { image: "the first frame" };

const wanSpeech = (r: SpeechRequest) => ({
  prompt: r.prompt,
  reference_image_urls: [r.imageUrl],
  reference_audio_urls: [r.voiceUrl],
  duration: r.seconds,
  resolution: HD,
  aspect_ratio: VERTICAL,
  audio: true,
});

const wanMotion = (r: VideoRequest) => ({
  prompt: r.prompt,
  start_image_url: r.imageUrl,
  duration: r.seconds,
  resolution: HD,
  audio: false,
});

const minimaxMotion = (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  duration: r.seconds,
  resolution: "768P",
  prompt_expansion_mode: "disabled",
});

const minimaxTurboSpeech = (r: SpeechRequest) => ({
  prompt: r.prompt,
  reference_image_urls: [r.imageUrl],
  reference_audio_urls: [r.voiceUrl],
  duration: r.seconds,
  resolution: "768P",
  aspect_ratio: VERTICAL,
  prompt_expansion_mode: "disabled",
});

const minimaxSpeech = (r: SpeechRequest) => {
  const { prompt, ...rest } = minimaxTurboSpeech(r);
  return { prompt, image_url: r.imageUrl, ...rest };
};

const seedanceSpeech = (r: SpeechRequest) => ({
  prompt: r.prompt,
  image_urls: [r.imageUrl],
  audio_urls: [r.voiceUrl],
  duration: asText(r.seconds),
  resolution: HD,
  aspect_ratio: VERTICAL,
  generate_audio: true,
});

const seedanceMotion = (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  duration: asText(r.seconds),
  resolution: HD,
  generate_audio: false,
});

const viduSpeech = (r: SpeechRequest) => ({
  prompt: r.prompt,
  reference_image_urls: [r.imageUrl],
  reference_audio_urls: [r.voiceUrl],
  audio: true,
  aspect_ratio: VERTICAL,
  duration: r.seconds,
  resolution: HD,
});

const viduMotion = (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  duration: r.seconds,
  resolution: HD,
});

const veoInput = (sound: boolean) => (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  duration: withS(r.seconds),
  resolution: HD,
  aspect_ratio: VERTICAL,
  generate_audio: sound,
});

const veoMotion = veoInput(false);
const veoSpeech = veoInput(true);

const omniInput = (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  aspect_ratio: VERTICAL,
  resolution: HD,
  duration: r.seconds,
});

const heygenInput = (r: VideoRequest) => ({
  prompt: r.prompt,
  image_url: r.imageUrl,
  duration: r.seconds,
  resolution: "768p",
  prompt_enhancement: "disabled",
});

const WAN_VOICE = { min: 0, max: 15 };
const HAPPY_WAN_VOICE = { min: 2, max: 45 };
const MINIMAX_VOICE = { min: 2, max: 15 };
const SEEDANCE_VOICE = { min: 1.8, max: 30.2 };
const VIDU_VOICE = { min: 3, max: 12 };
export const SWAP_VOICE_SEC = { min: 2, max: 30 };
export const SWAP_CLIP_MIN_SEC = 4;

const SEEDANCE_USD_PER_SEC = 0.473;
const SEEDANCE_FLASH_USD_PER_SEC = 0.302;
const VIDU_USD_PER_SEC = 0.095;
const VEO_WITH_SOUND_USD_PER_SEC = 0.4;
const VEO_FAST_WITH_SOUND_USD_PER_SEC = 0.15;
const VEO_LITE_WITH_SOUND_USD_PER_SEC = 0.05;
const VEO_LITE_SILENT_USD_PER_SEC = 0.03;
const OMNI_FLASH_720P_WITH_SOUND_USD_PER_SEC = 0.0819;
const HAPPY_WAN_USD_PER_SEC = 0.1;
const HAPPY_WAN_PRIME_USD_PER_SEC = 0.14;
const HEYGEN_VIDEO_ENDPOINT = "heygen/heygen-video/image-to-video";
const HEYGEN_VIDEO_WITH_SOUND_USD_PER_SEC = 0.035;
const HEYGEN_VIDEO_SILENT_USD_PER_SEC = 0.035;

const swappedSpeech = (
  endpoint: string,
  usdPerSec: number,
  input: (r: VideoRequest) => Record<string, unknown>,
): SwappedSpeechSide => ({
  endpoint,
  usdPerSec,
  voiceSec: SWAP_VOICE_SEC,
  names: START_FRAME,
  swapsVoice: true,
  input,
});

export const VIDEO_MODELS = [
  {
    id: "happy-wan",
    name: "Happy Wan",
    group: "standard",
    recommended: true,
    lengths: { min: 2, max: 45 },
    encodeSec: whole,
    speech: {
      endpoint: "alibaba/happy-wan/reference-to-video",
      usdPerSec: HAPPY_WAN_USD_PER_SEC,
      voiceSec: HAPPY_WAN_VOICE,
      names: NUMBERED,
      input: wanSpeech,
    },
    motion: {
      endpoint: "alibaba/happy-wan/image-to-video",
      usdPerSec: HAPPY_WAN_USD_PER_SEC,
      input: wanMotion,
    },
  },
  {
    id: "happy-wan-prime",
    name: "Happy Wan Prime",
    group: "standard",
    lengths: { min: 2, max: 45 },
    encodeSec: whole,
    speech: {
      endpoint: "alibaba/happy-wan/prime/reference-to-video",
      usdPerSec: HAPPY_WAN_PRIME_USD_PER_SEC,
      voiceSec: HAPPY_WAN_VOICE,
      names: NUMBERED,
      input: wanSpeech,
    },
    motion: {
      endpoint: "alibaba/happy-wan/prime/image-to-video",
      usdPerSec: HAPPY_WAN_PRIME_USD_PER_SEC,
      input: wanMotion,
    },
  },
  {
    id: "wan-3",
    name: "Wan 3.0",
    group: "standard",
    lengths: { min: 2, max: 30 },
    encodeSec: whole,
    speech: {
      endpoint: "alibaba/wan-3.0/reference-to-video",
      usdPerSec: VIDEO_USD_PER_SEC.wan.speech,
      voiceSec: WAN_VOICE,
      names: NUMBERED,
      input: wanSpeech,
    },
    motion: {
      endpoint: "alibaba/wan-3.0/image-to-video",
      usdPerSec: VIDEO_USD_PER_SEC.wan.motion,
      input: wanMotion,
    },
  },
  {
    id: "wan-3-prime",
    name: "Wan 3.0 Prime",
    group: "standard",
    lengths: { min: 2, max: 30 },
    encodeSec: whole,
    speech: {
      endpoint: "alibaba/wan-3.0-prime/reference-to-video",
      usdPerSec: 0.14,
      voiceSec: WAN_VOICE,
      names: NUMBERED,
      input: wanSpeech,
    },
    motion: {
      endpoint: "alibaba/wan-3.0-prime/image-to-video",
      usdPerSec: 0.14,
      input: wanMotion,
    },
  },
  {
    id: "seedance-2-5",
    name: "Seedance 2.5",
    group: "standard",
    lengths: { min: 4, max: 30 },
    encodeSec: asText,
    speech: {
      endpoint: "bytedance/seedance-2.5/us/reference-to-video",
      usdPerSec: SEEDANCE_USD_PER_SEC,
      voiceSec: SEEDANCE_VOICE,
      names: TAGGED,
      input: seedanceSpeech,
    },
    motion: {
      endpoint: "bytedance/seedance-2.5/us/image-to-video",
      usdPerSec: SEEDANCE_USD_PER_SEC,
      input: seedanceMotion,
    },
  },
  {
    id: "seedance-2-5-flash",
    name: "Seedance 2.5 Flash",
    group: "standard",
    lengths: { min: 4, max: 30 },
    encodeSec: asText,
    speech: {
      endpoint: "bytedance/seedance-2.5/flash/reference-to-video",
      usdPerSec: SEEDANCE_FLASH_USD_PER_SEC,
      voiceSec: SEEDANCE_VOICE,
      names: TAGGED,
      input: seedanceSpeech,
    },
    motion: {
      endpoint: "bytedance/seedance-2.5/flash/image-to-video",
      usdPerSec: SEEDANCE_FLASH_USD_PER_SEC,
      input: seedanceMotion,
    },
  },
  {
    id: "vidu-q4",
    name: "Vidu Q4",
    group: "standard",
    lengths: { min: 3, max: 16 },
    encodeSec: whole,
    promptLimit: { chars: 5000 },
    speech: {
      endpoint: "fal-ai/vidu/q4/reference-to-video",
      usdPerSec: VIDU_USD_PER_SEC,
      voiceSec: VIDU_VOICE,
      names: VIDU_NAMES,
      input: viduSpeech,
    },
    motion: {
      endpoint: "fal-ai/vidu/q4/image-to-video",
      usdPerSec: VIDU_USD_PER_SEC,
      input: viduMotion,
    },
  },
  {
    id: "kling-4",
    name: "Kling 4.0",
    group: "standard",
    lengths: { min: 3, max: 30 },
    encodeSec: whole,
    motion: {
      endpoint: "kling/v4/image-to-video",
      usdPerSec: 0.157,
      input: (r: VideoRequest) => ({
        prompt: r.prompt,
        start_image_url: r.imageUrl,
        duration: r.seconds,
        resolution: HD,
      }),
    },
  },
  {
    id: "kling-2-5-turbo",
    name: "Kling 2.5 Turbo",
    group: "standard",
    lengths: { values: [5, 10] },
    encodeSec: asText,
    promptLimit: { chars: 2500 },
    motion: {
      endpoint: "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
      usdPerSec: 0.07,
      input: (r: VideoRequest) => ({
        prompt: r.prompt,
        image_url: r.imageUrl,
        duration: asText(r.seconds),
      }),
    },
  },
  {
    id: "veo-3-1",
    name: "Veo 3.1",
    group: "standard",
    lengths: { values: [4, 6, 8] },
    encodeSec: withS,
    speech: swappedSpeech("fal-ai/veo3.1/image-to-video", VEO_WITH_SOUND_USD_PER_SEC, veoSpeech),
    motion: { endpoint: "fal-ai/veo3.1/image-to-video", usdPerSec: 0.2, input: veoMotion },
  },
  {
    id: "veo-3-1-fast",
    name: "Veo 3.1 Fast",
    group: "standard",
    lengths: { values: [4, 6, 8] },
    encodeSec: withS,
    speech: swappedSpeech(
      "fal-ai/veo3.1/fast/image-to-video",
      VEO_FAST_WITH_SOUND_USD_PER_SEC,
      veoSpeech,
    ),
    motion: { endpoint: "fal-ai/veo3.1/fast/image-to-video", usdPerSec: 0.1, input: veoMotion },
  },
  {
    id: "gemini-omni-flash",
    name: "Gemini Omni Flash 1.2",
    group: "standard",
    lengths: { min: 3, max: 15 },
    encodeSec: whole,
    speech: swappedSpeech(
      "google/gemini-omni-flash/v1.2/image-to-video",
      OMNI_FLASH_720P_WITH_SOUND_USD_PER_SEC,
      omniInput,
    ),
    motion: {
      endpoint: "google/gemini-omni-flash/v1.2/image-to-video",
      usdPerSec: 0.082,
      input: omniInput,
    },
  },
  {
    id: "flux-3-video",
    name: "FLUX 3 Video",
    group: "standard",
    lengths: { min: 5, max: 20 },
    encodeSec: whole,
    motion: {
      endpoint: "blackforestlabs/flux-3-max/image-to-video",
      usdPerSec: 0.17,
      input: (r: VideoRequest) => ({
        prompt: r.prompt,
        image_url: r.imageUrl,
        duration: r.seconds,
        resolution: HD,
        aspect_ratio: VERTICAL,
        generate_audio: false,
      }),
    },
  },
  {
    id: "grok-imagine-video",
    name: "Grok Imagine Video 1.5",
    group: "standard",
    lengths: { min: 1, max: 15 },
    encodeSec: whole,
    promptLimit: { chars: 4096 },
    motion: {
      endpoint: "xai/grok-imagine-video/v1.5/image-to-video",
      usdPerSec: 0.14,
      input: (r: VideoRequest) => ({
        prompt: r.prompt,
        image_url: r.imageUrl,
        duration: r.seconds,
        resolution: HD,
        generate_audio: false,
      }),
    },
  },
  {
    id: "minimax-h3-max",
    name: "MiniMax H3 Max",
    group: "standard",
    lengths: { min: 1, max: 15 },
    encodeSec: whole,
    runsLongerSec: 0.7,
    speech: {
      endpoint: "minimax/h3-max/reference-to-video",
      usdPerSec: VIDEO_USD_PER_SEC.minimaxH3.speech,
      voiceSec: MINIMAX_VOICE,
      names: NUMBERED,
      input: minimaxSpeech,
    },
    motion: {
      endpoint: "minimax/h3-max/image-to-video",
      usdPerSec: VIDEO_USD_PER_SEC.minimaxH3.motion,
      input: minimaxMotion,
    },
  },
  {
    id: "heygen-video",
    name: "HeyGen Video",
    group: "budget",
    recommended: true,
    lengths: { min: 5, max: 30 },
    encodeSec: whole,
    speech: swappedSpeech(HEYGEN_VIDEO_ENDPOINT, HEYGEN_VIDEO_WITH_SOUND_USD_PER_SEC, heygenInput),
    motion: {
      endpoint: HEYGEN_VIDEO_ENDPOINT,
      usdPerSec: HEYGEN_VIDEO_SILENT_USD_PER_SEC,
      input: heygenInput,
    },
  },
  {
    id: "veo-3-1-lite",
    name: "Veo 3.1 Lite",
    group: "budget",
    lengths: { values: [4, 6, 8] },
    encodeSec: withS,
    speech: swappedSpeech(
      "fal-ai/veo3.1/lite/image-to-video",
      VEO_LITE_WITH_SOUND_USD_PER_SEC,
      veoSpeech,
    ),
    motion: {
      endpoint: "fal-ai/veo3.1/lite/image-to-video",
      usdPerSec: VEO_LITE_SILENT_USD_PER_SEC,
      input: veoMotion,
    },
  },
  {
    id: "pixverse-v6",
    name: "PixVerse V6",
    group: "budget",
    lengths: { min: 1, max: 15 },
    encodeSec: whole,
    promptLimit: { bytes: 2048 },
    motion: {
      endpoint: "fal-ai/pixverse/v6/image-to-video",
      usdPerSec: 0.045,
      input: (r: VideoRequest) => ({
        prompt: r.prompt,
        image_url: r.imageUrl,
        resolution: HD,
        duration: r.seconds,
        generate_audio_switch: false,
      }),
    },
  },
  {
    id: "minimax-h3-max-turbo",
    name: "MiniMax H3 Max Turbo",
    group: "budget",
    lengths: { min: 1, max: 15 },
    encodeSec: whole,
    runsLongerSec: 0.7,
    speech: {
      endpoint: "minimax/h3-max-turbo/reference-to-video",
      usdPerSec: 0.08,
      voiceSec: MINIMAX_VOICE,
      names: NUMBERED,
      input: minimaxTurboSpeech,
    },
    motion: {
      endpoint: "minimax/h3-max-turbo/image-to-video",
      usdPerSec: 0.04,
      input: minimaxMotion,
    },
  },
] as const satisfies readonly VideoModel[];

export type VideoModelId = (typeof VIDEO_MODELS)[number]["id"];

export const AUTO_VIDEO_MODEL: VideoModelId = "happy-wan";

export const FALLBACK_VIDEO_MODELS: readonly VideoModelId[] = ["wan-3", "minimax-h3-max"];

const byId = new Map<string, VideoModel>(VIDEO_MODELS.map((m) => [m.id, m]));

export const isVideoModelId = (id: unknown): id is VideoModelId =>
  typeof id === "string" && byId.has(id);

export const canDo = (model: VideoModel, role: VideoRole) => Boolean(model[role]);

export const isRoleModelId = (role: VideoRole, id: unknown): id is VideoModelId =>
  isVideoModelId(id) && canDo(byId.get(id) as VideoModel, role);

export const videoModel = (id?: string | null): VideoModel =>
  byId.get(id ?? "") ?? (byId.get(AUTO_VIDEO_MODEL) as VideoModel);

export const roleModels = (role: VideoRole): VideoModel[] =>
  VIDEO_MODELS.filter((m: VideoModel) => canDo(m, role));

export const speechSide = (model: VideoModel): SpeechSide =>
  (model.speech ?? videoModel(AUTO_VIDEO_MODEL).speech) as SpeechSide;

export const motionSide = (model: VideoModel): MotionSide =>
  (model.motion ?? videoModel(AUTO_VIDEO_MODEL).motion) as MotionSide;

export const allowedSecs = (model: Pick<VideoModel, "lengths">): number[] =>
  "values" in model.lengths
    ? [...model.lengths.values]
    : Array.from(
        { length: model.lengths.max - model.lengths.min + 1 },
        (_, i) => (model.lengths as { min: number }).min + i,
      );

export const shortestSec = (model: Pick<VideoModel, "lengths">) => allowedSecs(model)[0] as number;

export const longestSec = (model: Pick<VideoModel, "lengths">) =>
  allowedSecs(model).at(-1) as number;

export function askedSec(model: Pick<VideoModel, "lengths">, wantedSec: number): number | null {
  const wanted = Math.max(0, wantedSec) - 1e-9;
  return allowedSecs(model).find((s) => s >= wanted) ?? null;
}

const LONGER_STEP_SEC = 2;

export function longerSpeechSec(model: Pick<VideoModel, "lengths">, asked: number): number {
  const allowed = allowedSecs(model);
  const longer = allowed.find((s) => s >= asked + LONGER_STEP_SEC);
  if (longer !== undefined) return longer;
  const longest = allowed.at(-1) as number;
  return longest > asked ? longest : asked + LONGER_STEP_SEC;
}

const encoder = new TextEncoder();

export function promptFits(model: Pick<VideoModel, "promptLimit">, prompt: string): boolean {
  const limit = model.promptLimit;
  if (!limit) return true;
  if (limit.chars !== undefined && [...prompt].length > limit.chars) return false;
  if (limit.bytes !== undefined && encoder.encode(prompt).length > limit.bytes) return false;
  return true;
}

export function modelsInTurn(role: VideoRole, chosen: string): VideoModel[] {
  const first = isRoleModelId(role, chosen) ? [chosen] : [];
  return [...new Set([...first, ...FALLBACK_VIDEO_MODELS])].map((id) => videoModel(id));
}

export function modelToTry(
  role: VideoRole,
  chosen: string,
  rejected: readonly string[],
  canTake: (model: VideoModel) => boolean = () => true,
): VideoModel | null {
  return modelsInTurn(role, chosen).find((m) => !rejected.includes(m.id) && canTake(m)) ?? null;
}

export const swapsVoice = (model: VideoModel) => Boolean(speechSide(model).swapsVoice);

export const speechAskedSec = (model: VideoModel, wantedSec: number) =>
  askedSec(model, swapsVoice(model) ? Math.max(wantedSec, SWAP_CLIP_MIN_SEC) : wantedSec);

export const speechModelToTry = (chosen: string, rejected: readonly string[], wantedSec: number) =>
  modelToTry("speech", chosen, rejected, (m) => speechAskedSec(m, wantedSec) !== null);

export const speechUsdPerSec = (model: VideoModel, rates: ClipRates) =>
  clipUsdPerSec(speechSide(model), rates);

export const motionUsdPerSec = (model: VideoModel, rates: ClipRates) =>
  clipUsdPerSec(motionSide(model), rates);

export const speechUsd = (model: VideoModel, asked: number, rates: ClipRates) =>
  asked * speechUsdPerSec(model, rates);

export const motionSec = (model: VideoModel, shotSec: number) =>
  askedSec(model, shotSec) ?? longestSec(model);

export const motionUsd = (model: VideoModel, shotSec: number, rates: ClipRates) =>
  motionSec(model, shotSec) * motionUsdPerSec(model, rates);

export const unitUsdPerSec = (model: VideoModel, role: VideoRole, rates: ClipRates) =>
  role === "speech"
    ? speechUsdPerSec(model, rates) + (swapsVoice(model) ? VOICE_SWAP_USD_PER_CLIP_SEC : 0)
    : motionUsdPerSec(model, rates);

export const sideOf = (model: VideoModel, role: VideoRole) =>
  role === "speech" ? speechSide(model) : motionSide(model);

export const SPEECH_MARGIN_SEC = 1;
