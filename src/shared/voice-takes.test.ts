import { describe, expect, it } from "vitest";
import type { VoiceTake } from "./ipc";
import {
  cleanTakes,
  nextVariant,
  pinnedVoiceChoice,
  sameVoiceKey,
  voiceTakesOf,
  withoutTake,
} from "./voice-takes";

const made = (n: string) => `${n.repeat(64)}.mp3`;
const upload = (n: string) => `upload-${n.repeat(64)}.mp3`;

const take = (file: string, patch: Partial<VoiceTake> = {}): VoiceTake => ({
  file,
  source: file.startsWith("upload-") ? "upload" : "made",
  at: "2026-12-03T10:00:00.000Z",
  ...patch,
});

describe("cleanTakes", () => {
  it("keeps valid takes in order, dropping bad names, bad shapes and repeats", () => {
    const kept = cleanTakes([
      take(made("a"), { model: "eleven-v4", variant: 2 }),
      take("../secret.mp3"),
      { file: made("b"), source: "made" },
      take(made("c"), { source: "upload" }),
      take(upload("d")),
      take(made("a"), { variant: 5 }),
      "nonsense",
    ]);
    expect(kept.map((t) => t.file)).toEqual([made("a"), upload("d")]);
    expect(kept[0]?.variant).toBe(2);
  });

  it("drops fields that are not what a take records", () => {
    const [cleaned] = cleanTakes([{ ...take(made("a")), model: "unknown", variant: -1 }]);
    expect(cleaned).toEqual(take(made("a")));
  });

  it("refuses what an imported file could carry into a prompt or a price", () => {
    const [cleaned] = cleanTakes([
      { ...take(made("a")), text: "x".repeat(5000), costUsd: -3, costBilled: true },
      { ...take(made("b")), at: "not a date" },
    ]);
    expect(cleaned?.text?.length).toBeLessThanOrEqual(200);
    expect(cleaned?.costUsd).toBeUndefined();
    expect(cleanTakes([{ ...take(made("b")), at: "not a date" }])).toEqual([]);
  });
});

describe("nextVariant", () => {
  it("starts at 0 for a model with no made take, else follows the highest", () => {
    const takes = [
      take(made("a"), { model: "eleven-v4", variant: 0 }),
      take(made("b"), { model: "eleven-v4", variant: 3 }),
      take(upload("c")),
    ];
    expect(nextVariant(takes, "gemini-flash")).toBe(0);
    expect(nextVariant(takes, "eleven-v4")).toBe(4);
  });
});

describe("withoutTake", () => {
  const takes = [
    take(made("a"), { at: "2026-12-01T00:00:00.000Z" }),
    take(made("b"), { at: "2026-12-03T00:00:00.000Z" }),
    take(upload("c"), { at: "2026-12-02T00:00:00.000Z" }),
  ];

  it("keeps the voice in use when another take is removed", () => {
    expect(withoutTake(takes, made("a"), upload("c"))).toEqual({
      takes: [takes[0], takes[1]],
      inUse: made("a"),
    });
  });

  it("moves the voice in use to the newest take left, or to none", () => {
    expect(withoutTake(takes, made("b"), made("b")).inUse).toBe(upload("c"));
    expect(withoutTake([takes[0] as VoiceTake], made("a"), made("a")).inUse).toBeNull();
  });

  it("never moves the voice in use to a take whose file is gone", () => {
    const gone = (file: string) => file !== upload("c");
    expect(withoutTake(takes, made("b"), made("b"), gone).inUse).toBe(made("a"));
  });
});

describe("sameVoiceKey", () => {
  const text = "Giọng nữ trẻ, miền Bắc";

  it("matches a character pinned to the automatic sample with one still on automatic", () => {
    const pinned = { voiceSample: made("a"), voiceTakes: [take(made("a"), { text })] };
    expect(sameVoiceKey(pinned, text)).toBe(sameVoiceKey({}, text));
  });

  it("tells a version made in the dialog apart from the automatic sample", () => {
    const own = { voiceSample: made("a"), voiceTakes: [take(made("a"), { text, costUsd: 0.007 })] };
    expect(sameVoiceKey(own, text)).not.toBe(sameVoiceKey({}, text));
  });
});

describe("voiceTakesOf", () => {
  it("lists an upload saved before takes were recorded, in use", () => {
    const saved = { voiceSample: upload("a"), updatedAt: "2026-11-28T00:00:00.000Z" };
    expect(voiceTakesOf(saved)).toEqual({
      takes: [{ file: upload("a"), source: "upload", at: "2026-11-28T00:00:00.000Z" }],
      inUse: upload("a"),
    });
  });
});

describe("the voice a character has in use", () => {
  const character = (voiceSample: string | undefined, voiceTakes?: VoiceTake[]) => ({
    id: "x",
    voiceSample,
    voiceTakes,
  });

  it("is ready and keeps the description of a made take, unlike an upload", () => {
    const choice = pinnedVoiceChoice(
      character(made("a"), [take(made("a"), { text: "Giọng nam trẻ, trầm" })]),
      "Giọng nữ trẻ",
      {},
    );
    expect(choice).toMatchObject({ file: made("a"), ready: true, text: "Giọng nam trẻ, trầm" });
    expect(choice).not.toHaveProperty("uploaded");
    expect(pinnedVoiceChoice(character(upload("b")), "Giọng nữ trẻ", {})).toMatchObject({
      uploaded: true,
      ready: true,
    });
  });

  it("is none for no sample or a name that is not a sample", () => {
    expect(pinnedVoiceChoice(character(undefined), "Giọng nữ trẻ", {})).toBeNull();
    expect(pinnedVoiceChoice(character("../x.mp3"), "Giọng nữ trẻ", {})).toBeNull();
  });
});
