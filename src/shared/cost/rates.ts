import { VOICE_PREVIEW_TEXT } from "../voice-request";

const GPT_IMAGE_EDIT = "openai/gpt-image-2.6/sunburst/edit";
const NANO_BANANA_EDIT = "fal-ai/nano-banana-pro/edit";
const WAN = "alibaba/wan-3.0/image-to-video";
const WAN_WITH_REFERENCES = "alibaba/wan-3.0/reference-to-video";
const MINIMAX_H3 = "minimax/h3-max/image-to-video";
const MINIMAX_H3_WITH_REFERENCES = "minimax/h3-max/reference-to-video";
const SOUND_EFFECTS = "elevenlabs/sound-effects/v3";
const SPEECH_FROM_TEXT = "google/gemini-3.8-flash-tts";
const SPEECH_FROM_TEXT_LITE = "google/gemini-3.8-flash-lite-tts";
const ELEVEN_V4 = "elevenlabs/tts/eleven-v4";
const ELEVEN_V4_TURBO = "elevenlabs/tts/eleven-v4-turbo";
const MINIMAX_SPEECH_HD = "fal-ai/minimax/speech-2.8-hd";
const MINIMAX_SPEECH_TURBO = "fal-ai/minimax/speech-2.8-turbo";
const XAI_SPEECH = "xai/tts/v1";
const HEYGEN_VOICE = "heygen/heygen-voice";
const HEYGEN_VOICE_TURBO = "heygen/heygen-voice/turbo";
const GPT_IMAGE_TEXT = "openai/gpt-image-2.6/sunburst/text-to-image";
const NANO_BANANA_TEXT = "fal-ai/nano-banana-pro";
const NANO_BANANA_2_1_TEXT = "google/nano-banana-2.1";
const NANO_BANANA_2_1_EDIT = "google/nano-banana-2.1/edit";
const SEEDREAM_TEXT = "bytedance/seedream/v5.5/text-to-image";
const SEEDREAM_EDIT = "bytedance/seedream/v5.5/edit";
const FLUX_2_PRO_TEXT = "fal-ai/flux-2-pro";
const FLUX_2_PRO_EDIT = "fal-ai/flux-2-pro/edit";
const FLUX_3_TEXT = "blackforestlabs/flux-3/text-to-image";
const FLUX_3_EDIT = "blackforestlabs/flux-3/edit-image";
const FLUX_3_1_TEXT = "blackforestlabs/flux-3.1/text-to-image";
const FLUX_3_1_EDIT = "blackforestlabs/flux-3.1/edit-image";
const NANO_BANANA_3_TEXT = "google/nano-banana-3";
const NANO_BANANA_3_EDIT = "google/nano-banana-3/edit";
const FLUX_3_1_FAST_EDIT = "blackforestlabs/flux-3.1/fast/edit-image";
const MUSE_TEXT = "meta/muse-image/text-to-image";
const MUSE_EDIT = "meta/muse-image/edit";
const MAI_IMAGE_TEXT = "microsoft/mai-image-2.7/text-to-image";
const MAI_IMAGE_EDIT = "microsoft/mai-image-2.7/edit";
const MAI_IMAGE_FLASH_TEXT = "microsoft/mai-image-2.7/flash/text-to-image";
const MAI_IMAGE_FLASH_EDIT = "microsoft/mai-image-2.7/flash/edit";
export const VOICE_SWAP_ENDPOINT = "bytedance/seed-audio-1.5/video-dubbing";

export const LIST_UNIT_PRICE_USD: Readonly<Record<string, number>> = {
  [GPT_IMAGE_EDIT]: 1,
  [NANO_BANANA_EDIT]: 0.15,
  [WAN]: 0.05,
  [WAN_WITH_REFERENCES]: 0.05,
  [MINIMAX_H3]: 0.05,
  [MINIMAX_H3_WITH_REFERENCES]: 0.05,
  [SOUND_EFFECTS]: 0.002,
  [SPEECH_FROM_TEXT]: 0.045,
  [SPEECH_FROM_TEXT_LITE]: 0.03,
  [ELEVEN_V4]: 0.08,
  [ELEVEN_V4_TURBO]: 0.04,
  [MINIMAX_SPEECH_HD]: 0.1,
  [MINIMAX_SPEECH_TURBO]: 0.06,
  [XAI_SPEECH]: 0.015,
  [HEYGEN_VOICE]: 0.03,
  [HEYGEN_VOICE_TURBO]: 0.004,
  [GPT_IMAGE_TEXT]: 1,
  [NANO_BANANA_TEXT]: 0.15,
  [NANO_BANANA_2_1_TEXT]: 1,
  [NANO_BANANA_2_1_EDIT]: 1,
  [NANO_BANANA_3_TEXT]: 1,
  [NANO_BANANA_3_EDIT]: 1,
  [SEEDREAM_TEXT]: 0.03,
  [SEEDREAM_EDIT]: 0.03,
  [FLUX_2_PRO_TEXT]: 0.03,
  [FLUX_2_PRO_EDIT]: 0.03,
  [FLUX_3_TEXT]: 0.048,
  [FLUX_3_EDIT]: 0.048,
  [FLUX_3_1_TEXT]: 0.03,
  [FLUX_3_1_EDIT]: 0.03,
  [FLUX_3_1_FAST_EDIT]: 0.015,
  [MUSE_TEXT]: 0.01,
  [MUSE_EDIT]: 0.01,
  [MAI_IMAGE_TEXT]: 1,
  [MAI_IMAGE_EDIT]: 1,
  [MAI_IMAGE_FLASH_TEXT]: 1,
  [MAI_IMAGE_FLASH_EDIT]: 1,
  [VOICE_SWAP_ENDPOINT]: 0.6 / 60,
};

export const UNVERIFIED_UNIT_PRICE_ENDPOINTS: ReadonlySet<string> = new Set([
  "alibaba/wan-3.0-prime/reference-to-video",
  "alibaba/wan-3.0-prime/image-to-video",
  "alibaba/happy-wan/reference-to-video",
  "alibaba/happy-wan/image-to-video",
  "alibaba/happy-wan/prime/reference-to-video",
  "alibaba/happy-wan/prime/image-to-video",
  "minimax/h3-max-turbo/reference-to-video",
  "minimax/h3-max-turbo/image-to-video",
  "bytedance/seedance-2.5/us/reference-to-video",
  "bytedance/seedance-2.5/us/image-to-video",
  "bytedance/seedance-2.5/flash/reference-to-video",
  "bytedance/seedance-2.5/flash/image-to-video",
  "fal-ai/vidu/q4/reference-to-video",
  "fal-ai/vidu/q4/image-to-video",
  "kling/v4/image-to-video",
  "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
  "fal-ai/veo3.1/image-to-video",
  "fal-ai/veo3.1/fast/image-to-video",
  "fal-ai/veo3.1/lite/image-to-video",
  "google/gemini-omni-flash/v1.2/image-to-video",
  "blackforestlabs/flux-3-max/image-to-video",
  "fal-ai/pixverse/v6/image-to-video",
  "xai/grok-imagine-video/v1.5/image-to-video",
  "fal-ai/stable-audio-25/text-to-audio",
]);

export const billedUnitsTrusted = (endpoint: string) =>
  !UNVERIFIED_UNIT_PRICE_ENDPOINTS.has(endpoint);

export const listUnitPriceUsd = (endpoint: string): number | null =>
  LIST_UNIT_PRICE_USD[endpoint] ?? null;

const unitPrice = (endpoint: string) => LIST_UNIT_PRICE_USD[endpoint] as number;

const WAN_REFERENCES_720P_WITH_AUDIO_BILLED_UNITS_PER_SEC_UNMEASURED = 2;
const WAN_720P_SILENT_BILLED_UNITS_PER_SEC_UNMEASURED = 2;
const MINIMAX_H3_768P_REFERENCES_BILLED_UNITS_PER_SEC_UNMEASURED = 1.6;
const MINIMAX_H3_768P_BILLED_UNITS_PER_SEC_UNMEASURED = 1.6;
const SPEECH_BILLED_UNITS_PER_SPOKEN_CHAR = 1 / 1000;
const GPT_IMAGE_EDIT_BILLED_UNITS_PER_STILL_ROUNDED_UP = 0.07;
const GPT_IMAGE_TEXT_BILLED_UNITS_PER_PICTURE_ROUNDED_UP = 0.035;
const GPT_IMAGE_EDIT_BILLED_UNITS_PER_PICTURE_UNMEASURED = 0.045;
const FLUX_3_1_FAST_1K_BILLED_UNITS_PER_STILL_UNMEASURED = 1;
const MUSE_BILLED_UNITS_PER_PICTURE_UNMEASURED = 1;
const MAI_IMAGE_PIXELS_PER_IMAGE_TOKEN = 1024;
const TOKENS_PER_MILLION = 1_000_000;
const MAI_IMAGE_BILLED_UNITS_PER_OUTPUT_TOKEN_UNMEASURED = 34 / TOKENS_PER_MILLION;
const MAI_IMAGE_BILLED_UNITS_PER_INPUT_IMAGE_TOKEN_UNMEASURED = 8 / TOKENS_PER_MILLION;
const MAI_IMAGE_FLASH_BILLED_UNITS_PER_OUTPUT_TOKEN_UNMEASURED = 10 / TOKENS_PER_MILLION;
const MAI_IMAGE_FLASH_BILLED_UNITS_PER_INPUT_IMAGE_TOKEN_UNMEASURED = 2.5 / TOKENS_PER_MILLION;
const SEEDREAM_BILLED_UNITS_PER_PICTURE = 1;
const SEEDREAM_BILLED_UNITS_PER_REFERENCE = 0.4;
export const SEEDREAM_FLAT_PRICE_MAX_PIXELS = 2_601_123;
const FLUX_2_PRO_BILLED_UNITS_FIRST_MEGAPIXEL = 1;
const FLUX_2_PRO_BILLED_UNITS_PER_EXTRA_MEGAPIXEL = 0.5;
const NANO_BANANA_3_2K_BILLED_UNITS_PER_PICTURE_ROUNDED_UP = 0.07;
const FLUX_3_1_2K_BILLED_UNITS_PER_PICTURE = 2;
const MEGAPIXEL = 1024 * 1024;

export const STILL_USD =
  GPT_IMAGE_EDIT_BILLED_UNITS_PER_STILL_ROUNDED_UP * unitPrice(GPT_IMAGE_EDIT);

export const SCENE_PICTURE_USD = {
  flux31Fast: FLUX_3_1_FAST_1K_BILLED_UNITS_PER_STILL_UNMEASURED * unitPrice(FLUX_3_1_FAST_EDIT),
  muse: MUSE_BILLED_UNITS_PER_PICTURE_UNMEASURED * unitPrice(MUSE_EDIT),
} as const;

export const PICTURE_USD = {
  gptImage: {
    text: GPT_IMAGE_TEXT_BILLED_UNITS_PER_PICTURE_ROUNDED_UP * unitPrice(GPT_IMAGE_TEXT),
    reference: GPT_IMAGE_EDIT_BILLED_UNITS_PER_PICTURE_UNMEASURED * unitPrice(GPT_IMAGE_EDIT),
  },
  muse: {
    text: MUSE_BILLED_UNITS_PER_PICTURE_UNMEASURED * unitPrice(MUSE_TEXT),
    reference: MUSE_BILLED_UNITS_PER_PICTURE_UNMEASURED * unitPrice(MUSE_EDIT),
  },
  seedream: {
    text: SEEDREAM_BILLED_UNITS_PER_PICTURE * unitPrice(SEEDREAM_TEXT),
    reference:
      (SEEDREAM_BILLED_UNITS_PER_PICTURE + SEEDREAM_BILLED_UNITS_PER_REFERENCE) *
      unitPrice(SEEDREAM_EDIT),
  },
  nanoBanana3: {
    text: NANO_BANANA_3_2K_BILLED_UNITS_PER_PICTURE_ROUNDED_UP * unitPrice(NANO_BANANA_3_TEXT),
    reference: NANO_BANANA_3_2K_BILLED_UNITS_PER_PICTURE_ROUNDED_UP * unitPrice(NANO_BANANA_3_EDIT),
  },
  flux31: {
    text: FLUX_3_1_2K_BILLED_UNITS_PER_PICTURE * unitPrice(FLUX_3_1_TEXT),
    reference: FLUX_3_1_2K_BILLED_UNITS_PER_PICTURE * unitPrice(FLUX_3_1_EDIT),
  },
} as const;

export interface PixelSize {
  width: number;
  height: number;
}

const megapixels = (size: PixelSize) => Math.ceil((size.width * size.height) / MEGAPIXEL);

export function flux2ProBilledUnits(output: PixelSize, inputs: readonly PixelSize[]): number {
  const extra = megapixels(output) - 1 + inputs.reduce((sum, size) => sum + megapixels(size), 0);
  return (
    FLUX_2_PRO_BILLED_UNITS_FIRST_MEGAPIXEL + extra * FLUX_2_PRO_BILLED_UNITS_PER_EXTRA_MEGAPIXEL
  );
}

export const flux2ProUsd = (output: PixelSize, inputs: readonly PixelSize[]) =>
  flux2ProBilledUnits(output, inputs) *
  unitPrice(inputs.length ? FLUX_2_PRO_EDIT : FLUX_2_PRO_TEXT);

export type MaiImageTier = "full" | "flash";

const MAI_IMAGE_TIERS: Readonly<
  Record<
    MaiImageTier,
    { text: string; edit: string; perOutputToken: number; perInputImageToken: number }
  >
> = {
  full: {
    text: MAI_IMAGE_TEXT,
    edit: MAI_IMAGE_EDIT,
    perOutputToken: MAI_IMAGE_BILLED_UNITS_PER_OUTPUT_TOKEN_UNMEASURED,
    perInputImageToken: MAI_IMAGE_BILLED_UNITS_PER_INPUT_IMAGE_TOKEN_UNMEASURED,
  },
  flash: {
    text: MAI_IMAGE_FLASH_TEXT,
    edit: MAI_IMAGE_FLASH_EDIT,
    perOutputToken: MAI_IMAGE_FLASH_BILLED_UNITS_PER_OUTPUT_TOKEN_UNMEASURED,
    perInputImageToken: MAI_IMAGE_FLASH_BILLED_UNITS_PER_INPUT_IMAGE_TOKEN_UNMEASURED,
  },
};

const imageTokens = (size: PixelSize) =>
  (size.width * size.height) / MAI_IMAGE_PIXELS_PER_IMAGE_TOKEN;

export function maiImageUsd(
  tier: MaiImageTier,
  output: PixelSize,
  reference: PixelSize | undefined,
): number {
  const rates = MAI_IMAGE_TIERS[tier];
  const units =
    imageTokens(output) * rates.perOutputToken +
    (reference ? imageTokens(reference) * rates.perInputImageToken : 0);
  return units * unitPrice(reference ? rates.edit : rates.text);
}

export const VIDEO_USD_PER_SEC = {
  wan: {
    speech:
      WAN_REFERENCES_720P_WITH_AUDIO_BILLED_UNITS_PER_SEC_UNMEASURED *
      unitPrice(WAN_WITH_REFERENCES),
    motion: WAN_720P_SILENT_BILLED_UNITS_PER_SEC_UNMEASURED * unitPrice(WAN),
  },
  minimaxH3: {
    speech:
      MINIMAX_H3_768P_REFERENCES_BILLED_UNITS_PER_SEC_UNMEASURED *
      unitPrice(MINIMAX_H3_WITH_REFERENCES),
    motion: MINIMAX_H3_768P_BILLED_UNITS_PER_SEC_UNMEASURED * unitPrice(MINIMAX_H3),
  },
} as const;

export const spokenTextUsd = (endpoint: string, spoken: string) =>
  [...spoken].length * SPEECH_BILLED_UNITS_PER_SPOKEN_CHAR * unitPrice(endpoint);

export const VOICE_SAMPLE_USD = spokenTextUsd(SPEECH_FROM_TEXT, VOICE_PREVIEW_TEXT);

export const SOUND_EFFECT_USD_PER_SEC = unitPrice(SOUND_EFFECTS);

const VOICE_SWAP_BILLED_UNITS_PER_SENT_CLIP_SEC = 1;

export const VOICE_SWAP_USD_PER_CLIP_SEC =
  VOICE_SWAP_BILLED_UNITS_PER_SENT_CLIP_SEC * unitPrice(VOICE_SWAP_ENDPOINT);

export const voiceSwapUsd = (sentClipSec: number) => sentClipSec * VOICE_SWAP_USD_PER_CLIP_SEC;

export interface ResultCost {
  usd: number | null;
  billed: boolean;
  billedUnits?: number;
}

export function resultCost(
  calculatedUsd: number | null,
  billedUnits: number | null,
  unitPriceUsd: number | null,
): ResultCost {
  if (billedUnits !== null && unitPriceUsd !== null) {
    return { usd: billedUnits * unitPriceUsd, billed: true, billedUnits };
  }
  return { usd: calculatedUsd, billed: false };
}

export const calculated = (usd: number | null): ResultCost => ({ usd, billed: false });
