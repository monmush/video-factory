import { describe, expect, it } from "vitest";
import { MODEL_GROUPS } from "./model-groups";
import { pickedLabel } from "./models";
import { soundModel, soundUsd } from "./sound-models";
import {
  askedSec,
  longerSpeechSec,
  modelsInTurn,
  modelToTry,
  motionSec,
  motionSide,
  promptFits,
  speechModelToTry,
  speechSide,
  VIDEO_MODELS,
  type VideoModel,
  videoModel,
} from "./video-models";

const REQUEST = { prompt: "p", imageUrl: "i", voiceUrl: "v", seconds: 5 };

describe("each video model is asked with its own fields and lengths", () => {
  it("sends the length as each endpoint wants it", () => {
    const duration = (id: string, seconds: number) =>
      motionSide(videoModel(id)).input({ ...REQUEST, seconds }).duration;
    expect(duration("wan-3", 5)).toBe(5);
    expect(duration("kling-2-5-turbo", 10)).toBe("10");
    expect(duration("veo-3-1-fast", 6)).toBe("6s");
    expect(duration("seedance-2-5", 7)).toBe("7");
    expect(speechSide(videoModel("seedance-2-5")).input(REQUEST)).toMatchObject({
      image_urls: ["i"],
      audio_urls: ["v"],
      duration: "5",
    });
  });

  it("every model makes a whole request for its shortest length", () => {
    for (const model of VIDEO_MODELS as readonly VideoModel[]) {
      const sides = [model.motion?.input, model.speech?.input].filter(Boolean);
      expect(sides.length).toBeGreaterThan(0);
      for (const input of sides) {
        const body = input?.({ ...REQUEST, seconds: askedSec(model, 1) as number }) ?? {};
        expect(body.prompt).toBe("p");
        expect(Object.values(body)).not.toContain(undefined);
      }
    }
  });

  it("every model sits in a menu group, with one recommended model per group", () => {
    const models = VIDEO_MODELS as readonly VideoModel[];
    expect(models.filter((m) => !m.group)).toEqual([]);
    for (const group of MODEL_GROUPS) {
      expect(models.filter((m) => m.group === group && m.recommended)).toHaveLength(1);
    }
  });

  it("asks the smallest allowed length that covers the shot", () => {
    expect(askedSec(videoModel("wan-3"), 1)).toBe(2);
    expect(askedSec(videoModel("wan-3"), 3.2)).toBe(4);
    expect(askedSec(videoModel("veo-3-1"), 4.5)).toBe(6);
    expect(askedSec(videoModel("kling-2-5-turbo"), 5)).toBe(5);
    expect(askedSec(videoModel("kling-2-5-turbo"), 11)).toBeNull();
  });

  it("a moving shot longer than a model allows asks the longest it can make", () => {
    expect(motionSec(videoModel("kling-2-5-turbo"), 12)).toBe(10);
    expect(motionSec(videoModel("veo-3-1-fast"), 9)).toBe(8);
  });

  it("a cut-off line is asked again on a length the model allows", () => {
    expect(longerSpeechSec(videoModel("wan-3"), 4)).toBe(6);
    expect(longerSpeechSec(videoModel("veo-3-1"), 4)).toBe(6);
    expect(longerSpeechSec(videoModel("veo-3-1"), 6)).toBe(8);
    expect(longerSpeechSec(videoModel("kling-2-5-turbo"), 5)).toBe(10);
  });

  it("counts a prompt limit in characters or bytes", () => {
    expect(promptFits(videoModel("kling-2-5-turbo"), "a".repeat(2500))).toBe(true);
    expect(promptFits(videoModel("kling-2-5-turbo"), "a".repeat(2501))).toBe(false);
    expect(promptFits(videoModel("pixverse-v6"), "ư".repeat(700))).toBe(true);
    expect(promptFits(videoModel("pixverse-v6"), "ư".repeat(1100))).toBe(false);
  });
});

describe("when the chosen model cannot make a clip", () => {
  it("tries Wan 3.0, then MiniMax, and never any other model", () => {
    expect(modelsInTurn("motion", "veo-3-1").map((m) => m.id)).toEqual([
      "veo-3-1",
      "wan-3",
      "minimax-h3-max",
    ]);
    expect(modelToTry("motion", "veo-3-1", ["veo-3-1", "wan-3"])?.id).toBe("minimax-h3-max");
    expect(modelToTry("motion", "veo-3-1", ["veo-3-1", "wan-3", "minimax-h3-max"])).toBeNull();
  });

  it("skips a model that cannot make a line that long", () => {
    expect(speechModelToTry("vidu-q4", [], 18)?.id).toBe("wan-3");
    expect(speechModelToTry("vidu-q4", [], 14)?.id).toBe("vidu-q4");
    expect(speechModelToTry("vidu-q4", ["vidu-q4"], 20)?.id).toBe("wan-3");
    expect(speechModelToTry("vidu-q4", ["wan-3"], 20)).toBeNull();
  });

  it("a model that only makes moving shots is never asked to speak", () => {
    expect(modelsInTurn("speech", "kling-4").map((m) => m.id)).toEqual(["wan-3", "minimax-h3-max"]);
  });
});

describe("sound models", () => {
  it("a model priced per clip costs the same however long the sound", () => {
    expect(soundUsd(soundModel("stable-audio-2-5"), 2)).toBeCloseTo(0.2);
    expect(soundUsd(soundModel("stable-audio-2-5"), 9)).toBeCloseTo(0.2);
    expect(soundUsd(soundModel("sound-effects-v3"), 4)).toBeGreaterThan(
      soundUsd(soundModel("sound-effects-v3"), 2),
    );
  });

  it("always tells Stable Audio how long the sound is", () => {
    expect(
      soundModel("stable-audio-2-5").input({ text: "rain", seconds: 2.3, loop: false }),
    ).toEqual({
      prompt: "rain",
      seconds_total: 3,
    });
  });
});

describe("the label of what a series picked", () => {
  it("names the first pick and counts the others", () => {
    expect(pickedLabel(undefined)).toBe("Tự động");
    expect(pickedLabel({ motion: "veo-3-1" })).toBe("Veo 3.1");
    expect(
      pickedLabel({ speech: "seedance-2-5", motion: "veo-3-1", sound: "stable-audio-2-5" }),
    ).toBe("Seedance 2.5 +2");
  });
});
