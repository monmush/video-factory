import { describe, expect, it } from "vitest";
import { swapHeard } from "./clip-check";
import { redoneUsd } from "./cost/charges.fixture";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { stepEstimates } from "./cost/estimate";
import { segmentStep, speechCost } from "./cost/speech-cost";
import { swapCost, swapEstimateUsd, swapStep } from "./cost/swap-cost";
import { finished, NOW, plannedJob, running, withStills } from "./job.fixture";
import { segmentPrompt } from "./model-requests";
import { AUTO_MODELS, unitPriceLabel } from "./models";
import { sentRequests } from "./paid-work";
import { redoTargets } from "./redo-targets";
import { reconcileJob, withSending } from "./request-reconcile";
import { sceneNotes } from "./scene-notes";
import { heardOf, type JobSegment, type SpeechBounds, speechTimeline } from "./speech";
import { usedModels } from "./used-models";
import { applyFix, canRestore, fixPriceUsd, retryPriceUsd } from "./video-fix";
import {
  type JobShot,
  jobPhase,
  localWorkFailed,
  nextActions,
  requestWithdrawn,
  resumeJob,
  retryShot,
  segmentHeard,
  stepGaveUp,
  stepReportedFailure,
  stopJob,
  type VideoJob,
} from "./video-job";
import { motionSide, speechAskedSec, swapsVoice, videoModel } from "./video-models";
import { runsPastTheLips, type SpokenTake } from "./voice-swap";

const LATER = "2026-11-25T11:00:00.000Z";
const FIRST = "line-1-1";
const CLIP_URL = "https://example.invalid/clip.mp4";
const SWAP_URL = "https://example.invalid/voice.mp3";
const OWN_SPEECH: SpeechBounds = { start: 0.4, end: 2.4 };
const SWAP_USD_PER_SEC = 0.01;

const onLite = () => running(withStills(plannedJob({ ...AUTO_MODELS, speech: "veo-3-1-lite" })));

const segmentOf = (job: VideoJob, id = FIRST) =>
  job.segments?.find((s) => s.id === id) as JobSegment;

const withSegment = (job: VideoJob, change: (s: JobSegment) => JobSegment, id = FIRST) => ({
  ...job,
  segments: job.segments?.map((s) => (s.id === id ? change(s) : s)),
});

function clipSent(job: VideoJob, model = "veo-3-1-lite", id = FIRST): VideoJob {
  return withSegment(
    job,
    (s) => ({
      ...s,
      state: "rendering",
      model,
      seconds: 4,
      requestId: `req-clip-${id}`,
      resultUrl: CLIP_URL,
      costUsd: 0.2,
    }),
    id,
  );
}

const clipHeard = (job: VideoJob, id = FIRST) =>
  segmentHeard(job, id, CLIP_URL, {
    clip: `speech-${id}.mp4`,
    clipSec: 4,
    speech: OWN_SPEECH,
    cutOff: false,
  });

function swapSent(job: VideoJob, id = FIRST): VideoJob {
  return withSegment(
    job,
    (s) =>
      s.swap
        ? {
            ...s,
            swap: { ...s.swap, state: "rendering", requestId: `req-swap-${id}`, sampleSec: 8 },
          }
        : s,
    id,
  );
}

function swapAnswered(job: VideoJob, id = FIRST): VideoJob {
  return withSegment(
    job,
    (s) => (s.swap ? { ...s, swap: { ...s.swap, resultUrl: SWAP_URL, costUsd: 0.16 } } : s),
    id,
  );
}

const heard = (speech: SpeechBounds, clipSec = 4): SpokenTake => ({
  clip: `speech-${FIRST}-voice.mp4`,
  clipSec,
  speech,
});

const ON_TIME: SpeechBounds = { start: 0.45, end: 2.6 };
const LATE: SpeechBounds = { start: 0.45, end: 3.98 };

const swapped = (job: VideoJob, speech = ON_TIME, id = FIRST) =>
  swapHeard(swapAnswered(swapSent(job, id), id), id, SWAP_URL, heard(speech), NOW);

const madeWhole = (job: VideoJob) =>
  ["line-1-1", "line-2-1", "line-3-1"].reduce(
    (j, id) => swapped(clipHeard(clipSent(j, "veo-3-1-lite", id), id), ON_TIME, id),
    job,
  );

function finishedOnLite(): VideoJob {
  const done = finished(plannedJob({ ...AUTO_MODELS, speech: "veo-3-1-lite" }));
  const segments = madeWhole(running(done)).segments ?? [];
  const { dialogueSec } = speechTimeline(heardOf(segments) ?? [], done.lines.length);
  return { ...done, segments, dialogueSec };
}

describe("which speaking models have their voice replaced", () => {
  it("the models that take no voice sample, and only them", () => {
    const swapping = [
      "veo-3-1",
      "veo-3-1-fast",
      "veo-3-1-lite",
      "gemini-omni-flash",
      "heygen-video",
    ];
    for (const id of swapping) expect(swapsVoice(videoModel(id))).toBe(true);
    expect(swapsVoice(videoModel("wan-3"))).toBe(false);
    expect(swapsVoice(videoModel("seedance-2-5"))).toBe(false);
  });

  it("is never asked for a clip shorter than the replacement takes", () => {
    expect(speechAskedSec(videoModel("gemini-omni-flash"), 3)).toBe(4);
    expect(speechAskedSec(videoModel("wan-3"), 3)).toBe(3);
    expect(speechAskedSec(videoModel("heygen-video"), 3)).toBe(5);
  });

  it("is listed at its clip price plus the replacement, and moving shots keep their price", () => {
    expect(unitPriceLabel("speech", "veo-3-1-lite", NO_MEASURED_RATES)).toBe("$0.06/giây");
    expect(motionSide(videoModel("veo-3-1-lite")).usdPerSec).toBe(0.03);
  });

  it("is asked with the picture as its first frame and no voice sample, keeping the voice's description", () => {
    const job = onLite();
    const prompt = segmentPrompt(job, segmentOf(job), videoModel("veo-3-1-lite"));
    expect(prompt).not.toMatch(/Audio 1|Image 1/);
    expect(prompt).toContain("the first frame");
    expect(prompt).toContain(`The speaker's voice is described as: "Giọng của`);
  });
});

describe("a clip whose voice is replaced", () => {
  it("is not done when its clip is kept: the replacement is sent next and the clip is never polled again", () => {
    const job = clipHeard(clipSent(onLite()));
    expect(segmentOf(job)).toMatchObject({ state: "rendering", requestId: "req-clip-line-1-1" });
    expect(segmentOf(job).swap).toMatchObject({ state: "queued", own: { speech: OWN_SPEECH } });
    expect(segmentOf(job).clip).toBeUndefined();
    const actions = nextActions(job, new Set());
    expect(actions).toContainEqual({ kind: "submit-swap", segment: FIRST });
    expect(
      actions.some((a) => "segment" in a && a.segment === FIRST && a.kind !== "submit-swap"),
    ).toBe(false);
  });

  it("is done when the replacement is heard, with the new voice's bounds and the same length", () => {
    const job = swapped(clipHeard(clipSent(onLite())));
    expect(segmentOf(job)).toMatchObject({
      state: "done",
      clip: "speech-line-1-1-voice.mp4",
      clipSec: 4,
      speech: ON_TIME,
    });
    expect(segmentOf(job).swap?.own.clip).toBe("speech-line-1-1.mp4");
  });

  it("a clip from a model that takes the voice sample is done at once, as before", () => {
    const job = clipHeard(clipSent(onLite(), "wan-3"));
    expect(segmentOf(job)).toMatchObject({ state: "done", clip: "speech-line-1-1.mp4" });
    expect(segmentOf(job).swap).toBeUndefined();
  });

  it("the video goes on to its timeline only after every replacement is done", () => {
    const whole = madeWhole(onLite());
    expect(jobPhase(whole)).toBe("voice");
    const oneLeft = swapSent(clipHeard(clipSent(onLite())));
    const rest = madeWhole(onLite()).segments?.filter((s) => s.id !== FIRST) ?? [];
    expect(jobPhase({ ...oneLeft, segments: [segmentOf(oneLeft), ...rest] })).toBe("speech");
  });
});

describe("a restart between the clip and its replacement", () => {
  const marked = () => withSending(clipHeard(clipSent(onLite())), { swap: FIRST }, "mark-7", 0);

  it("attaches a replacement sent just before by its mark, and polls it", () => {
    const { job } = reconcileJob(marked(), [
      {
        at: NOW,
        requestId: "req-swap",
        purpose: "voice-swap",
        sessionId: "s",
        scriptId: "x",
        segment: FIRST,
        attempt: "mark-7",
        sampleSec: 9,
      },
    ]);
    expect(segmentOf(job).swap).toMatchObject({
      state: "rendering",
      requestId: "req-swap",
      sampleSec: 9,
    });
    expect(nextActions(job, new Set())).toContainEqual({ kind: "poll-swap", segment: FIRST });
  });

  it("sends only the replacement again when nothing was sent, never the clip", () => {
    const { job } = reconcileJob(marked(), []);
    expect(segmentOf(job).swap?.sending).toBeUndefined();
    const actions = nextActions(job, new Set());
    expect(actions).toContainEqual({ kind: "submit-swap", segment: FIRST });
    expect(actions).not.toContainEqual({ kind: "submit-segment", segment: FIRST });
    expect(actions).not.toContainEqual({ kind: "poll-segment", segment: FIRST });
  });
});

describe("stopping and failing a replacement", () => {
  it("stop holds a replacement not sent yet; one in flight is withdrawn and both continue on resume", () => {
    const stopped = stopJob(clipHeard(clipSent(onLite())), NOW);
    expect(segmentOf(stopped).swap?.state).toBe("stopped");
    const inFlight = stopJob(swapSent(clipHeard(clipSent(onLite()))), NOW);
    expect(sentRequests(inFlight).map((r) => r.step)).toContainEqual({ swap: FIRST });
    const withdrawn = requestWithdrawn(inFlight, { swap: FIRST }, "req-swap-line-1-1");
    expect(segmentOf(withdrawn).swap).toMatchObject({ state: "stopped", requestId: undefined });
    const resumed = resumeJob(withdrawn, LATER);
    expect(segmentOf(resumed).swap?.state).toBe("queued");
    expect(segmentOf(resumed).requestId).toBe("req-clip-line-1-1");
  });

  it("fails the segment after its automatic retry, and Thử lại retries only the replacement", () => {
    const sent = swapSent(clipHeard(clipSent(onLite())));
    const once = stepReportedFailure(sent, { swap: FIRST }, "boom", "error", NOW);
    expect(segmentOf(once)).toMatchObject({ state: "rendering", swap: { state: "queued" } });
    const twice = stepReportedFailure(swapSent(once), { swap: FIRST }, "boom", "error", NOW);
    expect(segmentOf(twice)).toMatchObject({ state: "failed", swap: { state: "failed" } });
    const anchor = segmentOf(twice).speakerShot as number;
    const again = retryShot({ ...twice, status: "failed" }, anchor, LATER);
    expect(segmentOf(again)).toMatchObject({
      state: "rendering",
      requestId: "req-clip-line-1-1",
      swap: { state: "queued", own: { clip: "speech-line-1-1.mp4" } },
    });
    expect(retryPriceUsd({ ...twice, status: "failed" }, anchor, NO_MEASURED_RATES)).toBeCloseTo(
      4 * SWAP_USD_PER_SEC,
    );
    const resumed = resumeJob({ ...twice, status: "failed" }, LATER);
    expect(segmentOf(resumed)).toMatchObject({ requestId: "req-clip-line-1-1" });
  });
});

describe("the new voice and the lips", () => {
  it("runs past the lips when it ends more than 1.5 s after the model's own voice or is cut off", () => {
    expect(runsPastTheLips(OWN_SPEECH, { start: 0.4, end: 3.8 }, 6)).toBe(false);
    expect(runsPastTheLips(OWN_SPEECH, { start: 0.4, end: 4.0 }, 6)).toBe(true);
    expect(runsPastTheLips(OWN_SPEECH, { start: 0.4, end: 2.0 }, 2.02)).toBe(true);
  });

  it("is replaced once more on its own, then kept with a note on the scene", () => {
    const first = swapped(clipHeard(clipSent(onLite())), LATE);
    expect(segmentOf(first)).toMatchObject({
      state: "rendering",
      swap: { state: "queued", lipsRedone: true },
    });
    expect(first.autoRedos).toBeUndefined();
    const second = swapped(first, LATE);
    expect(segmentOf(second)).toMatchObject({ state: "done", speech: LATE });
    const shot = second.shots[segmentOf(second).speakerShot as number] as JobShot;
    expect(sceneNotes(second, shot)).toEqual([
      "Giọng mới lệch khẩu hình nên đã thay giọng lại.",
      "Giọng có thể lệch khẩu hình, hãy xem lại cảnh này.",
    ]);
  });

  it("is replaced once more even when the video has used up its automatic redos", () => {
    const spent = { ...clipHeard(clipSent(onLite())), autoRedos: 4 };
    const first = swapped(spent, LATE);
    expect(segmentOf(first).swap).toMatchObject({ state: "queued", lipsRedone: true });
    expect(first.autoRedos).toBe(4);
  });
});

describe("a paid replacement whose result could not be used on this machine", () => {
  const SWAP_REQUEST = `req-swap-${FIRST}`;
  const answered = () => swapAnswered(swapSent(clipHeard(clipSent(onLite()))));
  const failedTwice = () =>
    localWorkFailed(
      localWorkFailed(answered(), { swap: FIRST }, SWAP_REQUEST, "disk full"),
      { swap: FIRST },
      SWAP_REQUEST,
      "disk full",
    );

  it("keeps the request and its result, tries the work once more, then fails", () => {
    const once = localWorkFailed(answered(), { swap: FIRST }, SWAP_REQUEST, "disk full");
    expect(segmentOf(once).swap).toMatchObject({
      state: "rendering",
      requestId: "req-swap-line-1-1",
      resultUrl: SWAP_URL,
    });
    expect(nextActions(once, new Set())).toContainEqual({ kind: "poll-swap", segment: FIRST });
    expect(segmentOf(failedTwice())).toMatchObject({
      state: "failed",
      swap: { state: "failed", requestId: "req-swap-line-1-1", resultUrl: SWAP_URL },
    });
  });

  it("Thử lại redoes only the work on the saved result, at no cost", () => {
    const failed = { ...failedTwice(), status: "failed" as const };
    const anchor = segmentOf(failed).speakerShot as number;
    const again = retryShot(failed, anchor, LATER);
    expect(segmentOf(again).swap).toMatchObject({
      state: "rendering",
      requestId: "req-swap-line-1-1",
      resultUrl: SWAP_URL,
    });
    const actions = nextActions({ ...again, status: "running" }, new Set());
    expect(actions).toContainEqual({ kind: "poll-swap", segment: FIRST });
    expect(actions).not.toContainEqual({ kind: "submit-swap", segment: FIRST });
    expect(retryPriceUsd(failed, anchor, NO_MEASURED_RATES)).toBe(0);
    expect(swapCost.toMakeUsd(failed, NO_MEASURED_RATES)).toBeCloseTo(
      swapCost.toMakeUsd(answered(), NO_MEASURED_RATES),
    );
    const resumed = resumeJob(failed, LATER);
    expect(segmentOf(resumed).swap).toMatchObject({ state: "rendering", resultUrl: SWAP_URL });
  });

  it("is given up when the free retry fails again, so the next press is priced", () => {
    const failed = { ...failedTwice(), status: "failed" as const };
    const again = retryShot(failed, segmentOf(failed).speakerShot as number, LATER);
    const lost = localWorkFailed(again, { swap: FIRST }, SWAP_REQUEST, "disk full");
    expect(segmentOf(lost).swap).toMatchObject({ state: "failed", requestId: undefined });
    const refused = stepReportedFailure(again, { swap: FIRST }, "refused");
    expect(segmentOf(refused).swap).toMatchObject({ state: "failed", requestId: undefined });
    expect(swapCost.toMakeUsd(refused, NO_MEASURED_RATES)).toBeGreaterThan(
      swapCost.toMakeUsd(failed, NO_MEASURED_RATES),
    );
  });
});

describe("a replacement past its deadline", () => {
  it("whose cancel may not have stopped it fails at once, and only Thử lại sends it again", () => {
    const gaveUp = stepGaveUp(swapSent(clipHeard(clipSent(onLite()))), { swap: FIRST }, "late");
    expect(segmentOf(gaveUp)).toMatchObject({
      state: "failed",
      swap: { state: "failed", requestId: undefined },
    });
    expect(nextActions(gaveUp, new Set())).not.toContainEqual({
      kind: "submit-swap",
      segment: FIRST,
    });
    const anchor = segmentOf(gaveUp).speakerShot as number;
    const again = retryShot({ ...gaveUp, status: "failed" }, anchor, LATER);
    expect(segmentOf(again).swap?.state).toBe("queued");
  });

  it("a clip whose cancel may not have stopped it fails at once too", () => {
    const sent = withSegment(clipSent(onLite()), (s) => ({ ...s, resultUrl: undefined }));
    const gaveUp = stepGaveUp(sent, { segment: FIRST }, "late");
    expect(segmentOf(gaveUp)).toMatchObject({ state: "failed", requestId: undefined });
  });
});

describe("the price of a replacement", () => {
  it("has its own row beside the clip's, by the clip's seconds", () => {
    const job = onLite();
    const rows = stepEstimates(job, NO_MEASURED_RATES);
    expect(rows.find((r) => r.key === segmentStep(FIRST))).toMatchObject({
      group: "Cảnh nói",
      label: "Đoạn 1: Nói",
      usd: 4 * 0.05,
    });
    const swap = rows.find((r) => r.key === swapStep(FIRST));
    expect(swap).toMatchObject({
      group: "Thay giọng",
      label: "Đoạn 1: Thay giọng",
      quantity: "4 giây",
    });
    expect(swap?.usd).toBeCloseTo(4 * SWAP_USD_PER_SEC);
  });

  it("a clip shorter than the replacement takes is paid as sent, held to the shortest length", () => {
    const short = withSegment(swapSent(clipHeard(clipSent(onLite()))), (s) =>
      s.swap ? { ...s, swap: { ...s.swap, own: { ...s.swap.own, clipSec: 2.5 } } } : s,
    );
    expect(swapEstimateUsd(short, segmentOf(short))).toBeCloseTo(4 * SWAP_USD_PER_SEC);
  });

  it("retrying a failed clip whose voice is replaced is priced with its replacement", () => {
    const sent = withSegment(clipSent(onLite()), (s) => ({ ...s, resultUrl: undefined }));
    const once = stepReportedFailure(sent, { segment: FIRST }, "boom", "error", NOW);
    const twice = stepReportedFailure(clipSent(once), { segment: FIRST }, "boom", "error", NOW);
    const failed = { ...twice, status: "failed" as const };
    const anchor = segmentOf(failed).speakerShot as number;
    expect(retryPriceUsd(failed, anchor, NO_MEASURED_RATES)).toBeCloseTo(
      4 * 0.05 + 4 * SWAP_USD_PER_SEC,
    );
  });

  it("when only the replacement failed, only the replacement is left to pay", () => {
    const sent = swapSent(clipHeard(clipSent(onLite())));
    const once = stepReportedFailure(sent, { swap: FIRST }, "boom", "error", NOW);
    const twice = stepReportedFailure(swapSent(once), { swap: FIRST }, "boom", "error", NOW);
    expect(segmentOf(twice).state).toBe("failed");
    expect(speechCost.toMakeUsd(twice, NO_MEASURED_RATES)).toBeCloseTo(
      speechCost.toMakeUsd(sent, NO_MEASURED_RATES),
    );
  });

  it("a video whose clips take the voice sample has no replacement row", () => {
    const job = running(withStills(plannedJob()));
    expect(stepEstimates(job, NO_MEASURED_RATES).some((r) => r.group === "Thay giọng")).toBe(false);
  });

  it("a replacement made again for the lips is paid and shown as redone", () => {
    const first = swapped(clipHeard(clipSent(onLite())), LATE);
    const charged = {
      ...first,
      charges: [
        {
          at: NOW,
          kind: "voice" as const,
          step: swapStep(FIRST),
          usd: 0.16,
          billed: false,
          requestId: "req-swap-line-1-1",
        },
      ],
    };
    expect(redoneUsd(charged)).toBeCloseTo(0.16);
  });
});

describe("redoing a scene whose voice was replaced", () => {
  it("offers the voice first", () => {
    const done = finishedOnLite();
    const shot = done.shots[0] as JobShot;
    expect(redoTargets(done, shot)[0]).toBe("voice");
  });

  it("the voice replaces it again from the kept clip, paying only the replacement", () => {
    const done = finishedOnLite();
    const change = { op: "redo_voice" as const, shot: 0 };
    const fixed = applyFix(done, [change], LATER);
    expect(segmentOf(fixed)).toMatchObject({
      state: "rendering",
      requestId: "req-clip-line-1-1",
      costUsd: 0.2,
      swap: { state: "queued", own: { clip: "speech-line-1-1.mp4" } },
    });
    expect(fixPriceUsd(done, [change], LATER, NO_MEASURED_RATES)).toBeCloseTo(4 * SWAP_USD_PER_SEC);
  });

  it("a voice redo stopped before it is sent does not hold back the previous version, and resumes", () => {
    const done = finishedOnLite();
    const redone = applyFix(done, [{ op: "redo_voice", shot: 0 }], LATER);
    const stopped = stopJob(redone, LATER);
    expect(segmentOf(stopped)).toMatchObject({ state: "rendering", swap: { state: "stopped" } });
    expect(canRestore(stopped)).toBe(true);
    expect(segmentOf(resumeJob(stopped, LATER)).swap?.state).toBe("queued");
  });

  it("the video makes the clip again and then its replacement", () => {
    const done = finishedOnLite();
    const fixed = applyFix(done, [{ op: "redo_shot", shot: 0 }], LATER);
    expect(segmentOf(fixed)).toMatchObject({ state: "queued", swap: undefined });
    expect(fixPriceUsd(done, [{ op: "redo_shot", shot: 0 }], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      4 * 0.05 + 4 * SWAP_USD_PER_SEC,
    );
  });

  it("lists the replacement model among the models used", () => {
    expect(usedModels(finishedOnLite())).toContainEqual({
      kind: "swap",
      label: "Thay giọng",
      names: ["Seed Audio 1.5"],
    });
  });
});
