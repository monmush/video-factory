import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  automaticVoiceAsk,
  presetPool,
  type VoiceAsk,
  type VoiceModelId,
  voicePlan,
  voiceSampleUsd,
} from "./voice-models";
import { BASE_VOICES } from "./voice-request";

const OLD_MAN = { gender: "male", age: "old" } as const;
const YOUNG_WOMAN = { gender: "female", age: "young" } as const;
const TEXT = "Giọng nữ trẻ, miền Bắc, tươi sáng, nói nhanh";
const SPOKEN = "Chào bạn, hôm nay mình giới thiệu một món đồ rất hay.";

const instructionsOf = (text: string, character: VoiceAsk["character"]) =>
  voicePlan(automaticVoiceAsk(text, character)).input.style_instructions;

const ask = (patch: Partial<VoiceAsk>): VoiceAsk => ({
  ...automaticVoiceAsk(TEXT, YOUNG_WOMAN),
  ...patch,
});

describe("the automatic sample", () => {
  it("keeps the identity and file name samples were saved under before models existed", () => {
    const identity = voicePlan(automaticVoiceAsk(TEXT, YOUNG_WOMAN)).identity;
    expect(identity).toBe(
      [
        "google/gemini-3.8-flash-tts",
        "Achernar",
        'A young Vietnamese woman, a native speaker with a Northern Vietnamese (Hanoi) accent. The voice is described in Vietnamese as: "Giọng nữ trẻ, miền Bắc, tươi sáng, nói nhanh". Speaking naturally, as in everyday conversation. Clean, dry, close-microphone studio recording with no background sound and no music.',
      ].join("\n"),
    );
    expect(createHash("sha256").update(identity).digest("hex")).toBe(
      "61e6f3ed2a4923169c0b9b9d94013cb167a013b8f686d18b3d048ec5e49e9878",
    );
  });

  it("makes a different file for another variant, sentence or model", () => {
    const automatic = voicePlan(ask({})).identity;
    const others = [
      voicePlan(ask({ variant: 1 })).identity,
      voicePlan(ask({ spoken: SPOKEN })).identity,
      voicePlan(ask({ model: "gemini-flash-lite" })).identity,
    ];
    expect(new Set([automatic, ...others]).size).toBe(4);
  });

  it("is the same however the voice text is spaced", () => {
    const spaced = `  ${TEXT.replaceAll(" ", "   ")} `;
    expect(voicePlan(ask({ text: spaced })).identity).toBe(voicePlan(ask({})).identity);
  });

  it("differs when the character decides a different voice", () => {
    const text = "Trầm ấm, chậm rãi, miền Bắc";
    expect(voicePlan(ask({ text, character: OLD_MAN })).identity).not.toBe(
      voicePlan(ask({ text, character: { gender: "female", age: "old" } })).identity,
    );
  });
});

describe("the style instructions", () => {
  it("reads a male voice and the Northern accent from the voice text", () => {
    const plan = voicePlan(automaticVoiceAsk("Giọng nam lớn tuổi, miền Bắc, trầm ấm", {}));
    expect(BASE_VOICES.male).toContain(plan.preset);
    expect(plan.input.style_instructions).toContain(
      "An elderly Vietnamese man, a native speaker with a Northern Vietnamese (Hanoi) accent.",
    );
  });

  it("does not read the Southern region as a male voice", () => {
    const plan = voicePlan(automaticVoiceAsk("Giọng nữ trẻ, miền Nam, tươi sáng", {}));
    expect(BASE_VOICES.female).toContain(plan.preset);
    expect(plan.input.style_instructions).toContain(
      "A young Vietnamese woman, a native speaker with a Southern Vietnamese (Saigon) accent.",
    );
  });

  it("takes gender and age from the character when the voice text names none", () => {
    expect(instructionsOf("Trầm ấm, chậm rãi, miền Bắc", OLD_MAN)).toContain(
      "An elderly Vietnamese man,",
    );
  });

  it("lets the voice text win over the character", () => {
    expect(instructionsOf("Giọng nữ trẻ, miền Bắc, trong trẻo", OLD_MAN)).toContain(
      "A young Vietnamese woman,",
    );
  });

  it("leaves a foreign speaker's accent to the description", () => {
    expect(instructionsOf("Giọng nữ trẻ, người Hàn Quốc nói tiếng Việt", {})).toContain(
      "A young woman speaking Vietnamese with exactly the accent the description names.",
    );
  });
});

describe("the request each model receives", () => {
  const inputOf = (model: VoiceModelId) => {
    const plan = voicePlan(ask({ model, spoken: SPOKEN }));
    return { input: plan.input, preset: plan.preset };
  };

  it("gives Gemini the sentence, the preset and the style instructions", () => {
    const { input, preset } = inputOf("gemini-flash-lite");
    expect(input).toEqual({
      prompt: SPOKEN,
      voice: preset,
      style_instructions: instructionsOf(TEXT, YOUNG_WOMAN),
    });
  });

  it("gives Eleven the sentence, the preset and Vietnamese", () => {
    const { input, preset } = inputOf("eleven-v4");
    expect(input).toEqual({ text: SPOKEN, voice: preset, language_code: "vi" });
  });

  it("gives MiniMax the preset in its voice setting and a URL back", () => {
    const { input, preset } = inputOf("minimax-turbo");
    expect(input).toEqual({
      prompt: SPOKEN,
      voice_setting: { voice_id: preset },
      language_boost: "Vietnamese",
      output_format: "url",
    });
  });

  it("gives xAI and HeyGen the sentence, the preset and Vietnamese", () => {
    for (const model of ["xai", "heygen-turbo"] as const) {
      const { input, preset } = inputOf(model);
      expect(input).toEqual({ text: SPOKEN, voice: preset, language: "vi" });
    }
  });

  it("rotates through presets of the voice's gender only", () => {
    const male = "Giọng nam trẻ, miền Bắc, sáng";
    for (const model of ["eleven-v4", "minimax-hd", "xai", "heygen"] as const) {
      const pool = presetPool(model, "male");
      const presets = Array.from(
        { length: pool.length },
        (_, variant) => voicePlan(ask({ text: male, model, variant })).preset,
      );
      expect(new Set(presets)).toEqual(new Set(pool));
    }
  });
});

describe("the price of a sample", () => {
  it("counts only the characters of the sentence read aloud", () => {
    expect(voiceSampleUsd("eleven-v4", SPOKEN)).toBeCloseTo(([...SPOKEN].length / 1000) * 0.08);
  });

  it("reads the default sentence when the custom one is too short", () => {
    expect(voicePlan(ask({ spoken: "Xin chào" })).identity).toBe(voicePlan(ask({})).identity);
  });
});
