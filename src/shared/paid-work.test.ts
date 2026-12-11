import { describe, expect, it } from "vitest";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { frameUsd } from "./cost/estimate";
import { SOUND_EFFECT_USD_PER_SEC } from "./cost/rates";
import { placed, plannedJob, running, spoken, withStills } from "./job.fixture";
import {
  deleteWarning,
  keepsRunnerBusy,
  paidWork,
  quitConfirmation,
  stepsOut,
  stillOwedHint,
  stoppedWithNothingInFlight,
  videosBeingMade,
  windowCloseConfirmation,
} from "./paid-work";
import type { JobSound } from "./sound";
import type { JobSegment } from "./speech";
import { nextActions, resumesOnStart, type VideoJob } from "./video-job";
import { motionUsd, speechUsd, videoModel } from "./video-models";

const MOVING_USD = motionUsd(videoModel("wan-3"), 1, NO_MEASURED_RATES);
const MOVING = 1;

function made(sessionId: string, patch: Partial<VideoJob> = {}): VideoJob {
  return {
    ...placed(spoken(withStills(plannedJob()))),
    sessionId,
    scriptId: `${sessionId}-1`,
    ...patch,
  };
}

const rendering = (job: VideoJob, index: number, extra: object = {}) =>
  job.shots.map((s) =>
    s.index === index ? { ...s, state: "rendering" as const, requestId: `r${index}`, ...extra } : s,
  );

const sound = (requestId?: string): JobSound => ({
  id: "ambience",
  role: "ambience",
  text: "wind",
  seconds: 2,
  loop: true,
  attempts: 0,
  ...(requestId ? { requestId } : {}),
});

const segment = (patch: Partial<JobSegment> = {}): JobSegment => ({
  id: "line-1-a",
  line: 0,
  shots: [0],
  speakerShot: 0,
  characterId: "a",
  text: "Con chào ông ạ",
  frame: "character:a",
  hold: 0,
  state: "rendering",
  model: "wan-3",
  seconds: 4,
  requestId: "g1",
  retried: false,
  failures: 0,
  ...patch,
});

function shotsRunning(): VideoJob {
  const job = made("s1", { status: "running" });
  return {
    ...job,
    shots: rendering(job, MOVING),
    frames: job.frames.map((f, i) => (i === 0 ? { ...f, file: undefined, requestId: "f1" } : f)),
    sounds: [sound("n1")],
  };
}

function stoppedWithClipOut(): VideoJob {
  const job = made("s1", { status: "stopped" });
  return { ...job, scriptId: "s1-2", shots: rendering(job, MOVING) };
}

function speechWaiting(): VideoJob {
  return { ...made("s2", { status: "waiting" }), segments: [segment()] };
}

describe("paid work in progress", () => {
  it("counts videos being made and every request still out, with its calculated cost", () => {
    const idle = made("s3", { status: "idle" });
    const running = shotsRunning();
    const work = paidWork(
      [running, stoppedWithClipOut(), speechWaiting(), idle],
      NO_MEASURED_RATES,
    );
    expect(work.videos).toBe(2);
    expect(work.requests).toBe(5);
    expect(work.usd).toBeCloseTo(
      MOVING_USD +
        frameUsd(running, running.frames[0] as VideoJob["frames"][number]) +
        2 * SOUND_EFFECT_USD_PER_SEC +
        MOVING_USD +
        speechUsd(videoModel("wan-3"), 4, NO_MEASURED_RATES),
    );
  });

  it("a result already received is no longer out", () => {
    const job = shotsRunning();
    const received = {
      ...job,
      shots: rendering(job, MOVING, { resultUrl: "https://result" }),
      frames: job.frames.map((f) => ({ ...f, file: `${f.id}.png` })),
      sounds: [{ ...sound("n1"), resultUrl: "https://sound" }],
    };
    expect(paidWork([received], NO_MEASURED_RATES)).toEqual({ videos: 1, requests: 0, usd: 0 });
    const spoken = { ...speechWaiting(), segments: [segment({ resultUrl: "https://clip" })] };
    expect(paidWork([spoken], NO_MEASURED_RATES)).toEqual({ videos: 1, requests: 0, usd: 0 });
  });

  it("lists, per session, only the videos being made", () => {
    expect(
      videosBeingMade([
        shotsRunning(),
        stoppedWithClipOut(),
        speechWaiting(),
        made("s3", { status: "idle" }),
      ]),
    ).toEqual({ s1: 1, s2: 1 });
  });
});

const nothing = { videos: 0, requests: 0, usd: 0 };
const REOPEN = "Mở lại ứng dụng để nhận kết quả và tạo tiếp phần còn lại.";

describe("work that keeps the Mac awake", () => {
  it("includes a stopped video still waiting for a paid answer", () => {
    expect(keepsRunnerBusy(stoppedWithClipOut())).toBe(true);
  });

  it("includes a finished video being cut again", () => {
    expect(keepsRunnerBusy(made("s1", { status: "done", recut: true }))).toBe(true);
  });

  it("ends when a video is finished, stopped or failed with nothing out", () => {
    for (const status of ["done", "stopped", "failed", "review", "idle"] as const) {
      expect(keepsRunnerBusy(made("s1", { status }))).toBe(false);
    }
  });
});

describe("quit confirmation", () => {
  it("is not asked with no paid work in progress", () => {
    expect(quitConfirmation(nothing, 0)).toBeNull();
  });

  it("says what keeps being billed, what continues later and what is lost", () => {
    expect(quitConfirmation({ videos: 2, requests: 3, usd: 1.5 }, 1)).toEqual({
      message: "Đang tạo 2 video",
      detail: `3 yêu cầu đã gửi vẫn chạy và vẫn tính tiền (~$1.50). ${REOPEN} 1 bước đang tạo sẽ dừng khi bạn tắt app. Mở lại rồi bấm tạo lại như cũ để nhận kết quả, không mất thêm chi phí.`,
    });
  });

  it("with videos being made but nothing out, only says they continue later", () => {
    expect(quitConfirmation({ videos: 1, requests: 0, usd: 0 }, 0)).toEqual({
      message: "Đang tạo 1 video",
      detail: REOPEN,
    });
  });

  it("with a stopped video's requests still out, names no video count", () => {
    expect(quitConfirmation({ videos: 0, requests: 2, usd: 0.4 }, 0)).toEqual({
      message: "Đang tạo dở",
      detail: `2 yêu cầu đã gửi vẫn chạy và vẫn tính tiền (~$0.40). ${REOPEN}`,
    });
  });

  it("with only a blocking step running, says only that it is lost", () => {
    expect(quitConfirmation(nothing, 2)).toEqual({
      message: "Đang tạo dở",
      detail:
        "2 bước đang tạo sẽ dừng khi bạn tắt app. Mở lại rồi bấm tạo lại như cũ để nhận kết quả, không mất thêm chi phí.",
    });
  });
});

describe("closing the window", () => {
  it("is confirmed only while a blocking step runs", () => {
    expect(windowCloseConfirmation(0)).toBeNull();
    expect(windowCloseConfirmation(1)).toEqual({
      message: "Đang tạo dở",
      detail:
        "1 bước đang tạo sẽ dừng khi bạn tắt app. Mở lại rồi bấm tạo lại như cũ để nhận kết quả, không mất thêm chi phí.",
    });
  });
});

describe("deleting with paid work in progress", () => {
  it("warns only while videos are being made or requests are out", () => {
    expect(deleteWarning(nothing)).toBeNull();
    expect(deleteWarning({ videos: 2, requests: 0, usd: 0 })).toBe(
      "Đang tạo 2 video, sẽ dừng lại.",
    );
    expect(deleteWarning({ videos: 1, requests: 3, usd: 0.9 })).toBe(
      "Đang tạo 1 video. 3 yêu cầu đã gửi vẫn tính tiền (~$0.90), kết quả sẽ mất.",
    );
    expect(deleteWarning({ videos: 0, requests: 1, usd: 0.3 })).toBe(
      "1 yêu cầu đã gửi vẫn tính tiền (~$0.30), kết quả sẽ mất.",
    );
  });
});

describe("stopping", () => {
  it("shows the most that may still be billed, and nothing when nothing is out", () => {
    expect(stillOwedHint(0)).toBeUndefined();
    expect(stillOwedHint(0.42)).toBe("(vẫn trả tối đa ~$0.42)");
  });
});

describe("a video opened from another Mac's data", () => {
  const LATER = "2026-11-26T10:00:00.000Z";
  const inFlightEverywhere = (): VideoJob => {
    const job = running(placed(spoken(withStills(plannedJob()))));
    return {
      ...job,
      frames: job.frames.map((f, i) =>
        i === 0
          ? { ...f, file: undefined, requestId: "f1", submittedAt: LATER }
          : i === 1
            ? { ...f, file: undefined, sending: "attempt-1" }
            : f,
      ),
      shots: job.shots.map((s) =>
        s.index === 1 ? { ...s, state: "rendering" as const, requestId: "r1" } : s,
      ),
      voices: job.voices?.map((v, i) => (i === 0 ? { ...v, ready: false, requestId: "v1" } : v)),
    };
  };

  it("neither resumes nor asks the provider about requests sent from the other Mac", () => {
    const job = inFlightEverywhere();
    expect(resumesOnStart(job)).toBe(true);
    const opened = stoppedWithNothingInFlight(job, LATER);
    expect(opened.status).toBe("stopped");
    expect(resumesOnStart(opened)).toBe(false);
    expect(nextActions(opened, new Set())).toEqual([]);
    expect(stepsOut(opened)).toEqual([]);
  });

  it("keeps what was already made", () => {
    const job = inFlightEverywhere();
    const opened = stoppedWithNothingInFlight(job, LATER);
    expect(opened.frames.slice(2)).toEqual(job.frames.slice(2));
    expect(opened.segments).toEqual(job.segments);
  });
});
