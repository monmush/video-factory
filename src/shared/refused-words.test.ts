import { describe, expect, it } from "vitest";
import { jobEvents } from "./activity";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { costToFinishUsd } from "./cost/estimate";
import { plannedJob, running, withStills } from "./job.fixture";
import {
  lineBlocked,
  refusedLines,
  refusedLineText,
  refusesSending,
  shortWords,
} from "./refused-words";
import type { JobSegment } from "./speech";
import { applyFix, fixPriceUsd } from "./video-fix";
import {
  nextActions,
  onlyRefusedLinesLeft,
  refusedWordsHeldBack,
  resumeJob,
  retryShot,
  settle,
  stepReportedFailure,
  type VideoJob,
  withTriedModel,
} from "./video-job";
import { SWAP_MODEL } from "./voice-swap";

const AT = "2026-12-08T10:00:00.000Z";
const LATER = "2026-12-08T10:03:00.000Z";
const REFUSED = "content_policy_violation: the input was flagged";
const FIRST = "line-1-1";

const own = { clip: "speech-own.mp4", clipSec: 4, speech: { start: 0.4, end: 2.4 } };

const madeSegment = (s: JobSegment): JobSegment => ({
  ...s,
  state: "done",
  model: "wan-3",
  seconds: 4,
  clip: `speech-${s.id}.mp4`,
  clipSec: 4,
  speech: { start: 0.4, end: 2.4 },
  costUsd: 0.18,
});

const swapInFlight = (s: JobSegment): JobSegment => ({
  ...s,
  state: "rendering",
  model: "gemini-omni-flash",
  seconds: 4,
  swap: { state: "rendering", own, requestId: "r-swap", retried: false, failures: 0 },
});

function speaking(): VideoJob {
  const job = running(withStills(plannedJob()));
  return {
    ...job,
    segments: job.segments?.map((s) =>
      s.id === FIRST ? swapInFlight(s) : { ...s, state: "rendering", requestId: `r-${s.id}` },
    ),
  };
}

const first = (job: VideoJob) => job.segments?.find((s) => s.id === FIRST) as JobSegment;

const othersMade = (job: VideoJob): VideoJob => ({
  ...job,
  segments: job.segments?.map((s) => (s.id === FIRST ? s : madeSegment(s))),
});

const sendsTheFirstLine = (job: VideoJob) =>
  nextActions(job, new Set()).some((a) => "segment" in a && a.segment === FIRST);

const refusedOnce = () => stepReportedFailure(speaking(), { swap: FIRST }, REFUSED, undefined, AT);

describe("a line the provider refused for its words", () => {
  it("is remembered with the words and model it was refused on, and not tried again by itself", () => {
    const job = refusedOnce();
    const line = first(job);
    expect(line.state).toBe("failed");
    expect(line.refused).toEqual({
      step: "swap",
      model: SWAP_MODEL.id,
      text: speaking().segments?.[0]?.text,
    });
    expect(line.mishaps?.map((m) => m.kind)).toEqual(["refused"]);
    expect(sendsTheFirstLine(job)).toBe(false);
  });

  it("lets the other lines finish, then the video waits on that one line", () => {
    const job = refusedOnce();
    expect(settle(job).status).toBe("running");
    const waiting = settle(othersMade(job));
    expect(waiting.status).toBe("failed");
    expect(onlyRefusedLinesLeft(waiting)).toBe(true);
    expect(refusedLines(waiting)).toEqual([{ line: 0, words: waiting.lines[0]?.text }]);
  });

  it("is never sent again unchanged, however often the operator starts or retries", () => {
    let job = settle(othersMade(refusedOnce()));
    for (let press = 0; press < 3; press++) {
      job = settle(resumeJob(job, LATER));
      expect(sendsTheFirstLine({ ...job, status: "running" })).toBe(false);
      expect(first(job).swap?.state).toBe("failed");
      expect(() => retryShot(job, first(job).speakerShot ?? 0, LATER)).toThrow(
        /^Câu 1 bị từ chối: ".*". Hãy đổi lời trước khi thử lại\.$/,
      );
    }
    expect(first(job).mishaps?.filter((m) => m.kind === "refused")).toHaveLength(1);
  });

  it("is held back at the moment of sending without a new mishap in the activity log", () => {
    const before = settle(othersMade(refusedOnce()));
    const line = first(before);
    expect(refusesSending(line.refused, "swap", SWAP_MODEL.id, ` ${line.text}  `)).toBe(true);
    const held = refusedWordsHeldBack(before, { swap: FIRST });
    expect(first(held).state).toBe("failed");
    expect(jobEvents(before, held).filter((e) => e.name === "video-mishap")).toEqual([]);
  });

  it("goes again with new words, and the rest of the video continues", () => {
    const job = settle(othersMade(refusedOnce()));
    const text = "Vợ tôi dạo này suốt ngày cau có, ra đường chắc chẳng ai thèm nhìn!";
    const change = { op: "change_words" as const, line: 0, text };
    const fixed = applyFix(job, [change], LATER);
    const line = first(fixed);
    expect(fixed.status).toBe("waiting");
    expect(fixed.lines[0]?.text).toBe(text);
    expect(line.state).toBe("queued");
    expect(line.swap).toBeUndefined();
    expect(lineBlocked(line)).toBe(false);
    expect(refusesSending(line.refused, "swap", SWAP_MODEL.id, line.text)).toBe(false);
    expect(fixPriceUsd(job, [change], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      costToFinishUsd(fixed, NO_MEASURED_RATES) ?? Number.NaN,
    );
    expect(fixPriceUsd(job, [change], LATER, NO_MEASURED_RATES)).toBeGreaterThan(0);
  });

  it("refuses the same words again, naming the line", () => {
    const job = settle(othersMade(refusedOnce()));
    const same = { op: "change_words" as const, line: 0, text: job.lines[0]?.text ?? "" };
    expect(() => applyFix(job, [same], LATER)).toThrow(/^Câu 1 bị từ chối/);
  });

  it("may go again on a clip model that does not replace the voice", () => {
    const job = settle(othersMade(refusedOnce()));
    const retried = retryShot(job, first(job).speakerShot ?? 0, LATER, undefined, "wan-3");
    expect(first(retried).state).toBe("queued");
    expect(first(retried).pick).toBe("wan-3");
  });

  it("refused as a clip, blocks that model only", () => {
    const sent = speaking();
    const clip = withTriedModel(
      {
        ...sent,
        segments: sent.segments?.map((s) => (s.id === FIRST ? { ...s, swap: undefined } : s)),
      },
      FIRST,
      "wan-3",
    );
    const line = first(stepReportedFailure(clip, { segment: FIRST }, REFUSED, undefined, AT));
    expect(refusesSending(line.refused, "segment", "wan-3", line.text)).toBe(true);
    expect(refusesSending(line.refused, "segment", "seedance-2-5", line.text)).toBe(false);
  });

  it("keeps the automatic retry for a server error", () => {
    const job = stepReportedFailure(
      speaking(),
      { swap: FIRST },
      "Internal server error",
      undefined,
      AT,
    );
    expect(first(job).swap?.state).toBe("queued");
    expect(first(job).refused).toBeUndefined();
  });

  it("names the line in one short sentence", () => {
    expect(
      refusedLineText({
        line: 0,
        words: "Vợ tôi dạo này mặt nhăn như khỉ ăn ớt, ra đường ma nào thèm nhìn!",
      }),
    ).toBe('Câu 1 bị từ chối: "Vợ tôi dạo này mặt nhăn như khỉ ăn ớt…"');
    expect(shortWords("Chào ông.")).toBe("Chào ông.");
  });
});
