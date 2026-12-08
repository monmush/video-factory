import { describe, expect, it } from "vitest";
import type { ScriptLine } from "./ipc";
import {
  scriptLinesFollowing,
  splitLineWords,
  videoLineOf,
  waitingDrafts,
  withWordDraft,
} from "./line-words";
import type { VideoJob } from "./video-job";

const TWO_SCENES = ["Ừ cháu ngồi đây,", "uống chén trà đã cháu."];

describe("the new words of a line are shared out over its scenes", () => {
  it("keeps unchanged words with their scene and gives changed words to the scene they were in", () => {
    expect(splitLineWords(TWO_SCENES, "Ừ cháu ngồi đây, uống chén trà nóng đã cháu.")).toEqual([
      "Ừ cháu ngồi đây,",
      "uống chén trà nóng đã cháu.",
    ]);
    expect(splitLineWords(TWO_SCENES, "Ừ con ngồi đây, uống chén trà đã cháu.")).toEqual([
      "Ừ con ngồi đây,",
      "uống chén trà đã cháu.",
    ]);
  });

  it("gives words added exactly between two scenes to the scene before", () => {
    const parts = ["Thôi, anh bỏ cái này đi.", "Lên cửa hàng mà mua."];
    expect(
      splitLineWords(parts, "Thôi, anh bỏ cái này đi. Nhanh lên nào. Lên cửa hàng mà mua."),
    ).toEqual(["Thôi, anh bỏ cái này đi. Nhanh lên nào.", "Lên cửa hàng mà mua."]);
  });

  it("splits a change across scenes at a punctuation mark", () => {
    expect(
      splitLineWords(TWO_SCENES, "Ừ cháu cứ ngồi xuống đây, rồi mời ông uống chén trà nhé."),
    ).toEqual(["Ừ cháu cứ ngồi xuống đây,", "rồi mời ông uống chén trà nhé."]);
  });

  it("refuses words that cannot be split where the scenes change", () => {
    expect(splitLineWords(TWO_SCENES, "Ừ cháu ngồi đây uống chén trà đã cháu.")).toBeNull();
    expect(splitLineWords(TWO_SCENES, "Ừ.")).toBeNull();
    expect(splitLineWords(TWO_SCENES, "   ")).toBeNull();
  });

  it("gives a one-scene line all of its new words", () => {
    expect(splitLineWords(["Dạ cháu cảm ơn."], "  Dạ   con cảm ơn ông. ")).toEqual([
      "Dạ con cảm ơn ông.",
    ]);
  });
});

const lines = (...texts: string[]): ScriptLine[] =>
  texts.map((text, i) => ({ characterId: i % 2 ? "b" : "a", speaker: "", text }));

describe("words typed for a line wait on the video until they are used", () => {
  it("keeps a draft, and drops it when emptied or typed back to the current words", () => {
    const job: Pick<VideoJob, "lines" | "wordDrafts"> = {
      lines: lines("Một hai ba.", "Bốn năm sáu."),
    };
    const drafted = withWordDraft(job, 1, " Bốn  năm bảy. ");
    expect(waitingDrafts(drafted)).toEqual([
      { line: 1, text: "Bốn năm bảy.", against: "Bốn năm sáu." },
    ]);
    expect(waitingDrafts(withWordDraft(drafted, 1, ""))).toEqual([]);
    expect(withWordDraft(drafted, 1, "Bốn năm sáu.").wordDrafts).toBeUndefined();
  });

  it("drops a draft once its line no longer reads what it was written against", () => {
    const job = withWordDraft(
      withWordDraft({ lines: lines("Một hai ba.", "Bốn năm sáu.") }, 0, "Một hai bốn."),
      1,
      "Bốn năm bảy.",
    );
    const changed = { ...job, lines: lines("Một hai ba.", "Bốn năm tám.") };
    expect(waitingDrafts(changed).map((d) => d.line)).toEqual([0]);
  });
});

describe("the script follows the words of its video", () => {
  const script: ScriptLine[] = [
    { characterId: "a", speaker: "An", text: "Một hai ba." },
    { characterId: null, speaker: "", text: "Lời dẫn." },
    { characterId: "b", speaker: "Ba", text: "Bốn năm sáu." },
  ];

  it("takes the video's words for its spoken lines and leaves the rest alone", () => {
    const video = [script[0] as ScriptLine, { ...(script[2] as ScriptLine), text: "Bốn năm bảy." }];
    expect(scriptLinesFollowing(script, video)).toEqual([
      script[0],
      script[1],
      { ...script[2], text: "Bốn năm bảy." },
    ]);
    expect(videoLineOf(script, 2)).toBe(1);
    expect(videoLineOf(script, 1)).toBeNull();
  });

  it("changes nothing when the words agree or the lines do not match up", () => {
    const video = [script[0] as ScriptLine, script[2] as ScriptLine];
    expect(scriptLinesFollowing(script, video)).toBeNull();
    expect(scriptLinesFollowing(script, [script[0] as ScriptLine])).toBeNull();
    const otherSpeaker = [
      script[0] as ScriptLine,
      { ...(script[2] as ScriptLine), characterId: "a" },
    ];
    expect(scriptLinesFollowing(script, otherSpeaker)).toBeNull();
  });
});
