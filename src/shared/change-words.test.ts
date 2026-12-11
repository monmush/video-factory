import { describe, expect, it } from "vitest";
import { withInUsePaid } from "./cost/charges.fixture";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { shotEstimateUsd } from "./cost/estimate";
import { finished, NOW } from "./job.fixture";
import { waitingDrafts, withWordDraft } from "./line-words";
import { segmentEstimateUsd, segmentPrompt } from "./model-requests";
import { sceneNotes } from "./scene-notes";
import { heardOf, type JobSegment, speechTimeline } from "./speech";
import { applyFix, FixError, fixPriceUsd, fixScenes, restorePrevious } from "./video-fix";
import { type JobShot, placedOnTimeline, type VideoJob } from "./video-job";
import { videoModel } from "./video-models";

const LATER = "2026-11-25T11:00:00.000Z";
const SECOND_LINE = 1;
const THIRD_LINE = 2;
const MOVING_WIDE = 1;
const THIRD_SPEAKER = 4;

const done = (): VideoJob => {
  const job = finished();
  const dialogueSec = speechTimeline(
    heardOf(job.segments ?? []) ?? [],
    job.lines.length,
  ).dialogueSec;
  return withInUsePaid({ ...job, dialogueSec });
};

const withMovingWideClip = (job: VideoJob, clipSec: number): VideoJob => ({
  ...job,
  shots: job.shots.map((s) => (s.index === MOVING_WIDE ? { ...s, clipSec } : s)),
});

const segment = (job: VideoJob, id: string) => job.segments?.find((s) => s.id === id) as JobSegment;

const words = (line: number, text: string) => ({ op: "change_words" as const, line, text });

const queuedEstimate = (job: VideoJob, s: JobSegment) =>
  segmentEstimateUsd(job, s, NO_MEASURED_RATES) ?? Number.NaN;

describe("changing the words of one line of a finished video", () => {
  const change = words(THIRD_LINE, "Dạ cháu cảm ơn, ông pha trà thơm lắm ạ.");

  it("remakes only the clip whose words changed and puts the new words everywhere", () => {
    const job = done();
    const fixed = applyFix(job, [change], LATER);
    expect(fixed.segments?.map((s) => s.state)).toEqual(["done", "done", "queued"]);
    expect(segment(fixed, "line-3-1").text).toBe("Dạ cháu cảm ơn, ông pha trà thơm lắm ạ.");
    expect(segment(fixed, "line-1-1")).toEqual(segment(job, "line-1-1"));
    expect(fixed.lines[THIRD_LINE]?.text).toBe(change.text);
    expect(fixed.shots[THIRD_SPEAKER]?.text).toBe("ông pha trà thơm lắm ạ.");
    expect(fixed.plan?.shots[THIRD_SPEAKER]?.text).toBe("ông pha trà thơm lắm ạ.");
    expect(fixed.live?.plan.shots.shots[THIRD_SPEAKER]?.text).toBe("ông pha trà thơm lắm ạ.");
    expect(fixed.previous?.lines?.[THIRD_LINE]?.text).toBe(job.lines[THIRD_LINE]?.text);
    expect(fixScenes(job, [change], LATER)).toEqual([3, 4]);
  });

  it("costs that clip alone, its length asked from the new words", () => {
    const job = done();
    const fixed = applyFix(job, [change], LATER);
    expect(fixPriceUsd(job, [change], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      queuedEstimate(fixed, segment(fixed, "line-3-1")),
    );
  });

  it("keeps the model picked for the clip, forgets its old length and its old correction", () => {
    const job = done();
    const tried: VideoJob = {
      ...job,
      segments: job.segments?.map((s) =>
        s.id === "line-3-1" ? { ...s, pick: "seedance-2-5", atLeastSec: 14 } : s,
      ),
      shots: job.shots.map((s) =>
        s.index === THIRD_SPEAKER ? { ...s, note: "Say it slower." } : s,
      ),
    };
    const fixed = applyFix(tried, [change], LATER);
    const remade = segment(fixed, "line-3-1");
    expect(remade.pick).toBe("seedance-2-5");
    expect(remade.atLeastSec).toBeUndefined();
    expect(segmentPrompt(fixed, remade, videoModel("seedance-2-5"))).not.toContain(
      "Say it slower.",
    );
    const noted = applyFix(tried, [{ ...change, note: "Warmer." }], LATER);
    expect(segmentPrompt(noted, segment(noted, "line-3-1"), videoModel("seedance-2-5"))).toContain(
      "Warmer.",
    );
  });

  it("changes several lines in one fix and prices their sum", () => {
    const job = done();
    const both = [change, words(SECOND_LINE, "Ừ cháu ngồi đây, uống chén trà nóng đã cháu.")];
    const fixed = applyFix(job, both, LATER);
    expect(fixed.segments?.map((s) => s.state)).toEqual(["done", "queued", "queued"]);
    expect(fixPriceUsd(job, both, LATER, NO_MEASURED_RATES)).toBeCloseTo(
      queuedEstimate(fixed, segment(fixed, "line-2-1")) +
        queuedEstimate(fixed, segment(fixed, "line-3-1")),
    );
  });

  it("brings back the old words with the earlier version, and the new ones after it", () => {
    const job = done();
    const fixed = applyFix(job, [change], LATER);
    const made: VideoJob = {
      ...fixed,
      segments: fixed.segments?.map((s) =>
        s.state === "done"
          ? s
          : {
              ...s,
              state: "done",
              clip: "speech-r1.mp4",
              clipSec: 5,
              speech: { start: 0.3, end: 4 },
            },
      ),
      shots: fixed.shots.map((s) => ({
        ...s,
        state: "done",
        clip: s.clip ?? `shot-${s.index}-r1.mp4`,
      })),
      status: "done",
      final: "final-r1.mp4",
      dialogue: "dialogue-r1.mp3",
      cutRev: 1,
    };
    const back = restorePrevious(made, LATER);
    expect(back.lines).toEqual(job.lines);
    expect(back.shots[THIRD_SPEAKER]?.text).toBe(job.shots[THIRD_SPEAKER]?.text);
    expect(restorePrevious(back, LATER).lines[THIRD_LINE]?.text).toBe(change.text);
  });

  it("uses up the drafts it carries out and keeps the others waiting", () => {
    const job = withWordDraft(withWordDraft(done(), THIRD_LINE, change.text), 0, "Chào ông ạ.");
    const fixed = applyFix(job, [change], LATER);
    expect(waitingDrafts(fixed).map((d) => d.line)).toEqual([0]);
  });

  it("refuses unchanged or empty words, an unknown line and a video not finished", () => {
    const job = done();
    expect(() =>
      applyFix(job, [words(THIRD_LINE, job.lines[THIRD_LINE]?.text ?? "")], LATER),
    ).toThrow(FixError);
    expect(() => applyFix(job, [words(THIRD_LINE, "  ")], LATER)).toThrow(FixError);
    expect(() => applyFix(job, [words(9, "Một hai ba bốn.")], LATER)).toThrow(FixError);
    expect(() => applyFix({ ...job, status: "review" }, [change], LATER)).toThrow(FixError);
  });
});

describe("a silent scene inside a changed line", () => {
  const longer = words(
    SECOND_LINE,
    "Ừ cháu cứ ngồi xuống đây với ông một lát cho vui nhé, uống chén trà đã cháu.",
  );

  it("keeps its clip for free while the clip is long enough for its new place", () => {
    const job = withMovingWideClip(done(), 30);
    const fixed = applyFix(job, [longer], LATER);
    expect(fixed.shots[MOVING_WIDE]).toMatchObject({
      state: "done",
      clip: job.shots[MOVING_WIDE]?.clip,
    });
    expect(fixPriceUsd(job, [longer], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      queuedEstimate(fixed, segment(fixed, "line-2-1")),
    );
  });

  it("is made again, inside the price, when its new place is longer than its clip", () => {
    const job = withMovingWideClip(done(), 2);
    const fixed = applyFix(job, [longer], LATER);
    const wide = fixed.shots[MOVING_WIDE];
    expect(wide?.state).toBe("planned");
    expect(wide?.clip).toBeUndefined();
    expect(fixPriceUsd(job, [longer], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      queuedEstimate(fixed, segment(fixed, "line-2-1")) +
        shotEstimateUsd(fixed, wide as never, NO_MEASURED_RATES),
    );
    expect(shotEstimateUsd(fixed, wide as never, NO_MEASURED_RATES)).toBeGreaterThan(0);
  });
});

it("needs a model that can say the new words in one clip", () => {
  const job = done();
  const long = Array.from({ length: 60 }, () => "nói mãi").join(" ");
  expect(() => applyFix(job, [words(0, `${long}.`)], NOW)).toThrow("dài quá");
});

describe("a kept silent clip that turns out shorter than its new place", () => {
  const replaced = (job: VideoJob, clipSec: number): VideoJob => ({
    ...job,
    shots: job.shots.map((s) =>
      s.index === MOVING_WIDE ? { ...s, start: 2, end: 2.5, clipSec } : s,
    ),
  });
  const timeline = (job: VideoJob) =>
    speechTimeline(heardOf(job.segments ?? []) ?? [], job.lines.length);

  it("holds its last frame and asks the operator to look at the scene", () => {
    const job = replaced(done(), 0.5);
    const placed = placedOnTimeline(job, timeline(job), LATER);
    const wide = placed.shots[MOVING_WIDE] as JobShot;
    expect(wide.mishaps?.map((m) => m.kind)).toEqual(["held"]);
    expect(sceneNotes(placed, wide).join(" ")).toContain("xem lại cảnh này");
    const again = placedOnTimeline(replaced(placed, 0.5), timeline(placed), LATER);
    expect(again.shots[MOVING_WIDE]?.mishaps).toHaveLength(1);
  });

  it("says nothing while the clip still fills its place", () => {
    const job = replaced(done(), 30);
    const placed = placedOnTimeline(job, timeline(job), LATER);
    expect(placed.shots[MOVING_WIDE]?.mishaps ?? []).toEqual([]);
  });
});
