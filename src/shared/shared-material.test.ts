import { describe, expect, it } from "vitest";
import type { LiveDirection } from "./live-plan";
import { sharedClip, sharedPicture, sharedVoice } from "./shared-material";
import type { JobFrame, JobShot, JobStatus, VideoJob } from "./video-job";
import type { JobVoice } from "./voice-step";

const live = (motion: string) =>
  ({
    plan: { keyframes: [], routes: [{ route: "motion", input: { prompt: motion } }] },
  }) as unknown as LiveDirection;

const master = (patch: Partial<JobFrame> = {}): JobFrame => ({
  id: "kf:m",
  keyframe: "m",
  kind: "wide",
  material: "scene",
  retried: false,
  ...patch,
});

const moving = (patch: Partial<JobShot> = {}): JobShot => ({
  index: 0,
  route: "motion",
  keyframe: "m",
  kind: "wide",
  framing: null,
  lineIndex: 0,
  characterId: null,
  speaker: "",
  text: "",
  visual: "",
  productId: null,
  start: 0,
  end: 4,
  state: "queued",
  retried: false,
  failures: 0,
  ...patch,
});

const video = (
  scriptId: string,
  queuedAt: string,
  frame: Partial<JobFrame> = {},
  patch: Partial<VideoJob> = {},
): VideoJob => ({
  version: 4,
  sessionId: "s",
  scriptId,
  seriesId: "series",
  status: "running" as JobStatus,
  queuedAt,
  createdAt: queuedAt,
  updatedAt: queuedAt,
  title: scriptId,
  lines: [],
  useEnvironment: true,
  live: live("The camera pushes in."),
  frames: [master(frame)],
  shots: [moving()],
  ...patch,
});

const EARLY = "2026-11-25T10:00:00.000Z";
const LATE = "2026-11-25T10:05:00.000Z";

const from = (job: VideoJob, ...others: VideoJob[]) =>
  sharedPicture(job, job.frames[0] as JobFrame, [job, ...others]);
const waits = (job: VideoJob, ...others: VideoJob[]) => from(job, ...others) === "being-made";

describe("a picture shared with a video made at the same time", () => {
  it("lets the earlier of two running videos make a shared picture, and the later wait", () => {
    const early = video("a", EARLY);
    const late = video("b", LATE);
    expect(waits(early, late)).toBe(false);
    expect(waits(late, early)).toBe(true);
  });

  it("waits for a request already sent, whatever the order", () => {
    const sentLater = video("b", LATE, { requestId: "r" });
    expect(waits(video("a", EARLY), sentLater)).toBe(true);
    expect(waits(video("a", EARLY), video("b", LATE, { sending: "x" }))).toBe(true);
  });

  it("looks in the store again, without waiting, once the other video has made the picture", () => {
    const made = video("a", EARLY, { file: "m.png", source: "generated" });
    expect(from(video("b", LATE), made)).toBe("being-filed");
  });

  it("keeps waiting for a third video still making it, even when a second already made one", () => {
    const made = video("a", EARLY, { file: "m.png", source: "generated" });
    const sent = video("c", LATE, { requestId: "r" });
    expect(from(video("b", LATE), made, sent)).toBe("being-made");
  });

  it("makes the picture itself once the earlier video is no longer running", () => {
    for (const status of ["stopped", "failed", "waiting", "review", "done"] as const) {
      expect(waits(video("b", LATE), video("a", EARLY, {}, { status }))).toBe(false);
    }
  });

  it("makes the picture itself when the earlier video's picture was flagged by the check", () => {
    const flagged = video("a", EARLY, { file: "m.png", source: "generated", check: "text" });
    expect(from(video("b", LATE), flagged)).toBe("no");
  });

  it("never waits for an earlier picture that failed", () => {
    expect(waits(video("b", LATE), video("a", EARLY, { error: "x" }))).toBe(false);
  });

  it("never waits with a fresh or noted picture, nor for one", () => {
    expect(waits(video("b", LATE, { fresh: true }), video("a", EARLY))).toBe(false);
    expect(waits(video("b", LATE, { note: "smile" }), video("a", EARLY))).toBe(false);
    expect(waits(video("b", LATE), video("a", EARLY, { fresh: true, requestId: "r" }))).toBe(false);
    expect(waits(video("b", LATE), video("a", EARLY, { note: "smile" }))).toBe(false);
  });

  it("never waits for a video of another series", () => {
    expect(waits(video("b", LATE), video("a", EARLY, {}, { seriesId: "other" }))).toBe(false);
  });
});

describe("a moving clip shared with a video made at the same time", () => {
  const taker = (shot: Partial<JobShot> = {}, motion = "The camera pushes in.") =>
    video(
      "b",
      LATE,
      { file: "m.png", source: "material" },
      {
        shots: [moving(shot)],
        live: live(motion),
      },
    );
  const maker = (shot: Partial<JobShot> = {}) =>
    video("a", EARLY, { file: "m.png", source: "generated" }, { shots: [moving(shot)] });
  const clipFrom = (job: VideoJob, ...others: VideoJob[]) =>
    sharedClip(job, job.shots[0] as JobShot, job.frames[0] as JobFrame, [job, ...others]);
  const clipWaits = (job: VideoJob, ...others: VideoJob[]) =>
    clipFrom(job, ...others) === "being-made";

  it("waits for the clip the maker of its picture is making with the same motion", () => {
    expect(clipWaits(taker(), maker())).toBe(true);
    expect(clipWaits(taker(), maker({ state: "rendering", requestId: "r" }))).toBe(true);
  });

  it("waits for a clip the maker has not timed yet", () => {
    const untimed = maker({ state: "planned", start: undefined, end: undefined });
    expect(clipWaits(taker(), untimed)).toBe(true);
  });

  it("looks in the store again, without waiting, once the maker's clip is made", () => {
    expect(clipFrom(taker(), maker({ state: "done", clip: "shot-01.mp4" }))).toBe("being-filed");
    const replayed = maker({ state: "done", clip: "shot-01.mp4", reused: "item" });
    expect(clipFrom(taker(), replayed)).toBe("no");
  });

  it("makes its own clip when the motion differs or the maker's is too short", () => {
    expect(clipWaits(taker({}, "The camera tilts up."), maker())).toBe(false);
    expect(clipWaits(taker({ end: 6 }), maker())).toBe(false);
  });

  it("makes its own clip when the maker's will be longer than the one its own shot would ask for", () => {
    expect(clipWaits(taker({ end: 3 }), maker({ end: 7 }))).toBe(false);
    const turbo = { model: "kling-2-5-turbo" };
    expect(clipWaits(taker({ ...turbo, end: 3.5 }), maker({ ...turbo, end: 4.5 }))).toBe(true);
  });

  it("makes its own clip when the maker's shot speaks or failed", () => {
    expect(clipWaits(taker(), maker({ speech: "seg" }))).toBe(false);
    expect(clipWaits(taker(), maker({ state: "failed" }))).toBe(false);
  });
});

describe("a voice sample two videos made at the same time both need", () => {
  const voice = (patch: Partial<JobVoice> = {}): JobVoice => ({
    characterId: "a",
    text: "Giọng nữ trẻ",
    file: "sample.mp3",
    ready: false,
    retried: false,
    ...patch,
  });
  const speaking = (
    scriptId: string,
    queuedAt: string,
    patch: Partial<JobVoice> = {},
    job: Partial<VideoJob> = {},
  ) => video(scriptId, queuedAt, {}, { voices: [voice(patch)], ...job });
  const waitsForVoice = (job: VideoJob, ...others: VideoJob[]) =>
    sharedVoice(job, voice(), [job, ...others]);

  it("is made by the earlier video only, so it is paid once", () => {
    const first = speaking("first", EARLY);
    const second = speaking("second", LATE);
    expect(waitsForVoice(second, first)).toBe(true);
    expect(waitsForVoice(first, second)).toBe(false);
  });

  it("waits for a later video that already sent the request", () => {
    const first = speaking("first", EARLY);
    expect(waitsForVoice(first, speaking("second", LATE, { requestId: "r" }))).toBe(true);
    expect(waitsForVoice(first, speaking("second", LATE, { sending: "mark" }))).toBe(true);
  });

  it("stops waiting when the other video failed, stopped, or needs another voice", () => {
    const second = speaking("second", LATE);
    expect(waitsForVoice(second, speaking("first", EARLY, { error: "x" }))).toBe(false);
    expect(waitsForVoice(second, speaking("first", EARLY, {}, { status: "stopped" }))).toBe(false);
    expect(waitsForVoice(second, speaking("first", EARLY, { file: "other.mp3" }))).toBe(false);
    expect(waitsForVoice(second, speaking("first", EARLY, { ready: true }))).toBe(false);
  });
});
