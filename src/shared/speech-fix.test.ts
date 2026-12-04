import { describe, expect, it } from "vitest";
import { withInUsePaid } from "./cost/charges.fixture";
import { costToFinishUsd } from "./cost/estimate";
import { STILL_USD } from "./cost/rates";
import { finished, NOW } from "./job.fixture";
import { segmentPrompt, speechAttempt } from "./model-requests";
import {
  dialogueCuts,
  heardOf,
  type JobSegment,
  segmentEstimateUsd,
  speechTimeline,
} from "./speech";
import { applyFix, dialogueBefore, FixError, fixPriceUsd, restorePrevious } from "./video-fix";
import { jobPhase, nextActions, speechChoice, type VideoJob } from "./video-job";
import { speechSide, speechUsd, videoModel } from "./video-models";

const LATER = "2026-11-25T11:00:00.000Z";
const FIRST_SPEAKER = 0;
const SECOND_SPEAKER = 2;
const THIRD_SPEAKER = 4;
const MOVING = 1;

const timelineOf = (job: VideoJob) =>
  speechTimeline(heardOf(job.segments ?? []) ?? [], job.lines.length);

const joinedAsNow = (job: VideoJob): VideoJob => ({
  ...job,
  dialogueSec: timelineOf(job).dialogueSec,
});

const done = (): VideoJob => withInUsePaid(joinedAsNow(finished()));

const segmentOf = (job: VideoJob, shot: number) =>
  job.segments?.find((s) => s.speakerShot === shot) as JobSegment;

function madeAgain(job: VideoJob, clipSec: number, rev: number): VideoJob {
  const segments = job.segments?.map((s) =>
    s.state === "done"
      ? s
      : {
          ...s,
          state: "done" as const,
          model: speechChoice(job, s),
          seconds: 6,
          clip: `speech-${s.id}-r${rev}.mp4`,
          clipSec,
          speech: { start: 0.3, end: clipSec - 1 },
        },
  );
  const spoken = { ...job, segments };
  return {
    ...spoken,
    spokenBefore: undefined,
    dialogue: `dialogue-r${rev}.mp3`,
    dialogueSec: timelineOf(spoken).dialogueSec,
    shots: spoken.shots.map((s) =>
      s.state === "done"
        ? s
        : { ...s, state: "done" as const, clip: `shot-${s.index}-r${rev}.mp4` },
    ),
    status: "done",
    final: `final-r${rev}.mp4`,
    cutRev: rev,
  };
}

describe("remaking the speech of one speaking scene of a finished video", () => {
  it("remakes only that line's clip and keeps every other clip, sound and line", () => {
    const job = done();
    const fixed = applyFix(job, [{ op: "redo_shot", shot: THIRD_SPEAKER }], LATER);
    const remade = segmentOf(fixed, THIRD_SPEAKER);
    expect(remade).toMatchObject({ state: "queued", retried: false });
    expect(remade.clip).toBeUndefined();
    expect(fixed.segments?.filter((s) => s.state === "done")).toHaveLength(2);
    expect(fixed.shots.map((s) => s.state)).toEqual(["done", "done", "done", "queued", "queued"]);
    expect(fixed.shots[MOVING]?.clip).toBe(job.shots[MOVING]?.clip);
    expect(fixed.sounds).toEqual(job.sounds);
    expect(fixed.dialogue).toBeUndefined();
    expect(jobPhase(fixed)).toBe("speech");
    expect(nextActions({ ...fixed, status: "running" }, new Set()).map((a) => a.kind)).toEqual([
      "submit-segment",
    ]);
  });

  it("costs only that line's clip, on the model picked for it", () => {
    const job = done();
    const redo = { op: "redo_shot" as const, shot: SECOND_SPEAKER };
    const own = segmentOf(job, SECOND_SPEAKER);
    expect(fixPriceUsd(job, [redo], NOW)).toBeCloseTo(
      segmentEstimateUsd(speechChoice(job, own), { ...own, state: "queued", seconds: undefined }) ??
        Number.NaN,
    );
    const onSeedance = fixPriceUsd(job, [{ ...redo, model: "seedance-2-5" }], NOW);
    const fixed = applyFix(job, [{ ...redo, model: "seedance-2-5" }], NOW);
    const remade = segmentOf(fixed, SECOND_SPEAKER);
    expect(speechChoice(fixed, remade)).toBe("seedance-2-5");
    expect(onSeedance).toBeCloseTo(
      speechUsd(videoModel("seedance-2-5"), segmentEstimateSec(fixed, remade)),
    );
    expect(fixed.models).toEqual(job.models);
    expect(() => applyFix(job, [{ ...redo, model: "veo-3-1" }], NOW)).toThrow(FixError);
  });

  it("asks the model again with the operator's correction and a clean slate", () => {
    const job = done();
    const tried = {
      ...job,
      segments: job.segments?.map((s) =>
        s.speakerShot === SECOND_SPEAKER
          ? { ...s, rejectedModels: ["wan-3"], cutOffs: 1, atLeastSec: 12 }
          : s,
      ),
    };
    const fixed = applyFix(
      tried,
      [{ op: "redo_shot", shot: SECOND_SPEAKER, note: "Say it slower." }],
      NOW,
    );
    const remade = segmentOf(fixed, SECOND_SPEAKER);
    expect(remade.rejectedModels).toBeUndefined();
    expect(remade.atLeastSec).toBeUndefined();
    expect(speechAttempt(fixed, remade).model?.id).toBe("wan-3");
    expect(segmentPrompt(fixed, remade, videoModel("wan-3"))).toContain("Say it slower.");
    const refused = { ...remade, rejectedModels: ["wan-3"] };
    expect(speechAttempt(fixed, refused).model?.id).toBe("minimax-h3-max");
  });

  it("still refuses to change the words of a line", () => {
    const line = [{ op: "replace_line" as const, line: 1, shots: [] }];
    expect(() => applyFix(done(), line, NOW)).toThrow("Chưa sửa được phần lời nói");
  });
});

describe("the new dialogue takes the unchanged lines from the previous dialogue file", () => {
  it("cuts each unchanged line where it sat in the previous dialogue, and the remade line from its new clip", () => {
    const job = done();
    const old = timelineOf(job);
    const fixed = applyFix(job, [{ op: "redo_shot", shot: SECOND_SPEAKER }], LATER);
    expect(fixed.spokenBefore?.dialogue).toBe("dialogue.mp3");
    const made = madeAgain(fixed, 5, 1);
    const cuts = dialogueCuts(
      timelineOf(made).pieces,
      (id) => made.segments?.find((s) => s.id === id)?.clip,
      fixed.spokenBefore,
    );
    expect(old.pieces.map((p) => p.at)).toEqual([0, 2.3, 4.6]);
    expect(cuts).toEqual([
      { file: "dialogue.mp3", from: 0, to: 2.3 },
      { file: "speech-line-2-1-r1.mp4", from: 0.15, to: 4.15 },
      { file: "dialogue.mp3", from: 4.6, to: 6.9 },
    ]);
  });

  it("works out where each line sat from what the record already holds", () => {
    const job = done();
    const before = dialogueBefore(job, new Set(["line-1-1"]));
    expect(before.pieces.map((p) => [p.segment, p.at])).toEqual([
      ["line-2-1", 2.3],
      ["line-3-1", 4.6],
    ]);
    expect(() => dialogueBefore({ ...job, dialogueSec: 8 }, new Set())).toThrow(FixError);
  });

  it("goes back to the previous version and remakes another line from that one, after its raw clips are gone", () => {
    const fixed = applyFix(done(), [{ op: "redo_shot", shot: SECOND_SPEAKER }], LATER);
    const second = madeAgain(fixed, 5, 1);
    const back = restorePrevious(second, LATER);
    expect(back.dialogue).toBe("dialogue.mp3");
    expect(segmentOf(back, SECOND_SPEAKER).clipSec).toBe(4);
    const forth = restorePrevious(back, LATER);
    expect(forth.dialogue).toBe("dialogue-r1.mp3");
    const again = applyFix(forth, [{ op: "redo_shot", shot: FIRST_SPEAKER }], LATER);
    expect(again.spokenBefore?.dialogue).toBe("dialogue-r1.mp3");
    expect(again.spokenBefore?.pieces.map((p) => [p.segment, p.at])).toEqual([
      ["line-2-1", 2.3],
      ["line-3-1", 6.3],
    ]);
    expect(again.previous?.dialogue).toBe("dialogue-r1.mp3");
  });
});

describe("redrawing the picture a speaking line starts from", () => {
  it("remakes every line that starts from it and prices the picture and all of them", () => {
    const job = done();
    const redraw = [{ op: "redo_still" as const, frame: "kf:an" }];
    const fixed = applyFix(job, redraw, LATER);
    expect(fixed.segments?.map((s) => s.state)).toEqual(["queued", "done", "queued"]);
    expect(fixed.shots.map((s) => s.state)).toEqual(["queued", "done", "done", "queued", "queued"]);
    const lines = (fixed.segments ?? [])
      .filter((s) => s.state === "queued")
      .reduce((n, s) => n + (segmentEstimateUsd(speechChoice(fixed, s), s) ?? 0), 0);
    expect(fixPriceUsd(job, redraw, NOW)).toBeCloseTo(STILL_USD + lines);
    expect(costToFinishUsd(fixed)).toBeCloseTo(STILL_USD + lines);
  });
});

function segmentEstimateSec(job: VideoJob, segment: JobSegment): number {
  const usd = segmentEstimateUsd(speechChoice(job, segment), segment) ?? 0;
  return usd / speechSide(videoModel(speechChoice(job, segment))).usdPerSec;
}
