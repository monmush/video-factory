import { describe, expect, it } from "vitest";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { costToFinishUsd, shotEstimateUsd } from "./cost/estimate";
import type { ScriptLine } from "./ipc";
import { finished, NOW, placed, plannedJob, running, spoken, withStills } from "./job.fixture";
import { ACCOUNT_REFUSED } from "./mishaps";
import { keepsRunnerBusy, sentRequests } from "./paid-work";
import type { JobSegment } from "./speech";
import { retryPriceUsd } from "./video-fix";
import {
  frameFor,
  JOB_VERSION,
  type JobShot,
  type JobStep,
  jobPhase,
  localWorkFailed,
  migrateJob,
  newJob,
  nextActions,
  remainingSec,
  resumeJob,
  resumesOnStart,
  retryShot,
  runThrough,
  settle,
  shotFailed,
  stepGaveUp,
  stepReportedFailure,
  stepThrew,
  stopJob,
  type VideoJob,
} from "./video-job";
import { requestsInFlight } from "./video-queue";

function patch<T>(list: T[], i: number, fields: Partial<T>) {
  list[i] = { ...(list[i] as T), ...fields };
}
const line = (characterId: string | null, text: string): ScriptLine => ({
  characterId,
  speaker: characterId ?? "Ai đó",
  text,
});

const readyForShots = (fields: Partial<VideoJob> = {}): VideoJob => ({
  ...running(placed(spoken(withStills(plannedJob())))),
  ...fields,
});

const roundTrip = (job: unknown) => migrateJob(JSON.parse(JSON.stringify(job)));

describe("a new job", () => {
  it("keeps only lines of a library speaker, and plans before anything else", () => {
    const j = newJob({
      sessionId: "s",
      seriesId: "x",
      scriptId: "1",
      title: "T",
      lines: [line("a", "Một"), line(null, "Không ai"), line("b", " "), line("b", "Hai ")],
      useEnvironment: true,
      models: { image: "gpt-image", speech: "wan-3", motion: "wan-3", sound: "sound-effects-v3" },
      now: NOW,
    });
    expect(j.lines.map((l) => [l.characterId, l.text])).toEqual([
      ["a", "Một"],
      ["b", "Hai"],
    ]);
    expect(jobPhase({ ...j, status: "running" })).toBe("plan");
    expect(nextActions({ ...j, status: "running" }, new Set())).toEqual([{ kind: "plan" }]);
    expect(costToFinishUsd(j, NO_MEASURED_RATES)).toBeNull();
  });

  it("is saved and read back unchanged", () => {
    const job = plannedJob();
    expect(roundTrip(job)).toEqual(job);
  });
});

describe("transitions", () => {
  it("stop: queued shots are never sent, rendering ones keep going", () => {
    const j = readyForShots();
    patch(j.shots, 1, { state: "rendering", requestId: "r1" });
    const stopped = stopJob(j, NOW);
    expect(stopped.status).toBe("stopped");
    expect(stopped.shots.map((s) => s.state)).toEqual([
      "stopped",
      "rendering",
      "stopped",
      "stopped",
      "stopped",
    ]);
    expect(nextActions(stopped, new Set())).toEqual([{ kind: "poll-shot", index: 1 }]);
  });

  it("resume continues from what exists and only pays for what is missing", () => {
    const j = readyForShots();
    patch(j.shots, 1, { state: "done", clip: "c1.mp4", clipSec: 1, costUsd: 0.1 });
    const resumed = resumeJob(stopJob(j, NOW), NOW);
    expect(resumed.status).toBe("waiting");
    expect(resumed.shots.map((s) => s.state)).toEqual([
      "queued",
      "done",
      "queued",
      "queued",
      "queued",
    ]);
    expect(resumed.dialogue).toBe("dialogue.mp3");
    expect(costToFinishUsd(resumed, NO_MEASURED_RATES)).toBe(0);
  });

  it("making everything continues a paused, stopped or running job without stopping again", () => {
    const paused = settle({ ...withStills(plannedJob()), pause: true, status: "running" });
    expect(paused.status).toBe("review");
    const resumed = settle(runThrough(paused, NOW));
    expect([resumed.status, resumed.reviewed]).toEqual(["waiting", true]);
    const stopped = runThrough(stopJob(readyForShots(), NOW), NOW);
    expect(stopped.status).toBe("waiting");
  });

  it("stopped before the timeline: shots go back to planned", () => {
    const resumed = resumeJob(stopJob(running(plannedJob()), NOW), NOW);
    expect(resumed.shots.every((s) => s.state === "planned")).toBe(true);
  });

  it("a failed provider attempt retries once, then fails", () => {
    const s = { ...(readyForShots().shots[1] as JobShot), state: "rendering" as const };
    const first = shotFailed({ ...s, requestId: "r" }, "boom");
    expect([first.state, first.retried, first.requestId]).toEqual(["queued", true, undefined]);
    const second = shotFailed({ ...first, state: "rendering", requestId: "r2" }, "boom");
    expect([second.state, second.error]).toEqual(["failed", "boom"]);
  });

  it("a failed shot fails the job once nothing else is open; retry by hand resumes it", () => {
    const j = readyForShots();
    j.shots = j.shots.map((s, i) =>
      i === 1 ? { ...s, state: "failed", retried: true } : { ...s, state: "done" },
    );
    const failed = settle(j);
    expect(failed.status).toBe("failed");
    const retried = retryShot(failed, 1, NOW);
    expect(retried.status).toBe("waiting");
    expect(retried.shots[1]).toMatchObject({ state: "queued", retried: false });
  });

  it("a job with its final video is done", () => {
    expect(settle(readyForShots({ final: "final.mp4" })).status).toBe("done");
  });
});

describe("next actions and resume", () => {
  it("waits for a staging already in progress instead of starting a second one", () => {
    const sentWhileStaging: VideoJob = {
      ...newJob({
        sessionId: "s",
        seriesId: "x",
        scriptId: "1",
        title: "T",
        lines: [line("a", "Một")],
        useEnvironment: true,
        models: { image: "gpt-image", speech: "wan-3", motion: "wan-3", sound: "sound-effects-v3" },
        now: NOW,
      }),
      status: "running",
      planning: true,
    };
    expect(nextActions(sentWhileStaging, new Set())).toEqual([]);
    expect(nextActions({ ...sentWhileStaging, planning: undefined }, new Set())).toEqual([
      { kind: "plan" },
    ]);
  });

  it("sends the moving shot and one local shot at a time", () => {
    const j = readyForShots();
    expect(nextActions(j, new Set())).toEqual([
      { kind: "submit-shot", index: 0 },
      { kind: "submit-shot", index: 1 },
    ]);
    patch(j.shots, 0, { state: "done", clip: "c.mp4" });
    expect(nextActions(j, new Set(["shot:1"]))).toEqual([{ kind: "submit-shot", index: 2 }]);
  });

  it("after a restart, saved requests are polled, never resubmitted", () => {
    const j = readyForShots();
    patch(j.shots, 1, { state: "rendering", requestId: "r1" });
    patch(j.frames, 0, { file: undefined, requestId: "f0" });
    const actions = nextActions(j, new Set());
    expect(actions).toContainEqual({ kind: "poll-shot", index: 1 });
    expect(actions).toContainEqual({ kind: "poll-frame", frame: "kf:master" });
    expect(actions.some((a) => a.kind === "submit-shot" && a.index === 1)).toBe(false);
    expect(actions.some((a) => a.kind === "frame")).toBe(false);
    expect(resumesOnStart(j)).toBe(true);
  });

  it("never auto-starts a job that was not started", () => {
    expect(resumesOnStart(plannedJob())).toBe(false);
    expect(nextActions(plannedJob(), new Set())).toEqual([]);
  });

  it("assembles once every shot is done", () => {
    const j = readyForShots();
    j.shots = j.shots.map((s) => ({ ...s, state: "done", clip: "c.mp4", clipSec: 3 }));
    expect(nextActions(j, new Set())).toEqual([{ kind: "assemble" }]);
  });
});

describe("time left", () => {
  const avg = { plan: 60, frame: 40, shot: 120, assemble: 15 };
  it("counts the shots left as one round, all sent at once", () => {
    const j = readyForShots();
    expect(remainingSec(j, avg, Date.parse(NOW))).toBe(120 + 15);
    j.shots = j.shots.map((s) => ({ ...s, state: "rendering", requestId: "r", submittedAt: NOW }));
    expect(remainingSec(j, avg, Date.parse(NOW) + 30_000)).toBe(90 + 15);
  });

  it("before the stills, counts the stills, the speech and the shots", () => {
    const j = { ...running(plannedJob()), phaseStartedAt: NOW };
    expect(remainingSec(j, avg, Date.parse(NOW) + 10_000)).toBe(30 + 120 + 120 + 15);
  });
});

const savedV2 = (job: VideoJob, fields: Record<string, unknown>) => ({
  ...JSON.parse(JSON.stringify(job)),
  version: 2,
  ...fields,
});

describe("jobs saved before there was one way of making videos", () => {
  it("a video made by the video model keeps working with the model its level used", () => {
    const paid: VideoJob = {
      ...readyForShots(),
      charges: [{ at: NOW, kind: "still", step: "s", usd: 1, billed: true }],
    };
    const fast = migrateJob(savedV2(paid, { voiceMode: "native", level: "fast", model: "x" }));
    expect(fast).toMatchObject({
      version: JOB_VERSION,
      models: { image: "gpt-image", speech: "minimax-h3-max", motion: "minimax-h3-max" },
      modelsKept: true,
    });
    expect(fast).not.toHaveProperty("voiceMode");
    expect(fast).not.toHaveProperty("level");
    expect(jobPhase(fast)).toBe("shots");
    const high = migrateJob(savedV2(paid, { voiceMode: "native", level: "high" }));
    expect(high.models?.speech).toBe("wan-3");
    const waiting = migrateJob(savedV2(plannedJob(), { voiceMode: "native", level: "balanced" }));
    expect(waiting.modelsKept).toBeUndefined();
    expect(waiting.plan).toBeDefined();
  });

  it("a finished video made the old way stays as it is, to watch and save", () => {
    const done = finished();
    const old = migrateJob(savedV2(done, { level: "balanced", model: "kling" }));
    expect(old).toMatchObject({ dubbed: true, final: "final.mp4", status: "done" });
    expect(old.shots).toEqual(done.shots);
    expect(old.models).toEqual(done.models);
    expect(jobPhase(old)).toBe("done");
  });

  it("a finished video made the old way shows the version that was in use", () => {
    const done = finished();
    const other = { ...done, final: "final-high.mp4", shots: done.shots.slice(0, 2) };
    const saved = savedV2(done, {
      level: "balanced",
      chosen: "high",
      takes: [
        {
          level: "high",
          status: "done",
          cut: { frames: other.frames, shots: other.shots, final: other.final, routes: [] },
        },
      ],
    });
    const old = migrateJob(saved) as VideoJob & { takes?: { level?: string; cut: unknown }[] };
    expect(old.final).toBe("final-high.mp4");
    expect(old.shots).toHaveLength(2);
    expect(old).not.toHaveProperty("chosen");
    expect(old.takes?.map((t) => t.level)).toEqual(["balanced"]);
    expect(old.takes?.[0]?.cut).toMatchObject({ final: "final.mp4" });
  });

  it("a video made the old way but not finished starts again, keeping the operator's wishes", () => {
    const direction = [{ at: NOW, want: "cười tươi", words: "Chào ông" }];
    const half = { ...readyForShots(), rev: 2, direction, productIds: ["p"] };
    const again = migrateJob(savedV2(half, { level: "balanced" }));
    expect(again).toMatchObject({
      version: JOB_VERSION,
      status: "idle",
      rev: 3,
      oldFiles: true,
      direction,
      productIds: ["p"],
      lines: half.lines,
    });
    expect(again.plan).toBeUndefined();
    expect(again.frames).toEqual([]);
    expect(again.dialogue).toBeUndefined();
    expect(again.charges).toBeUndefined();
  });

  it("jobs saved before shot plans read as a finished video made the old way", () => {
    const old = {
      version: 1,
      sessionId: "s",
      seriesId: "x",
      scriptId: "1",
      title: "T",
      status: "done",
      queuedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      useEnvironment: true,
      dialogue: "dialogue.mp3",
      dialogueSec: 7,
      lineSpans: [
        { start: 0.1, end: 3 },
        { start: 3.4, end: 6.8 },
      ],
      frames: [{ characterId: "a", file: "frame-a.png", retried: false }],
      shots: [
        { index: 0, lineIndex: 0, characterId: "a", speaker: "A", text: "Một", state: "done" },
        { index: 1, lineIndex: 1, characterId: "a", speaker: "A", text: "Hai", state: "done" },
      ].map((s) => ({ ...s, clip: "shot.mp4", retried: false, failures: 0 })),
      final: "final.mp4",
    };
    const j = migrateJob(old);
    expect(j).toMatchObject({ version: JOB_VERSION, dubbed: true });
    expect(jobPhase(j)).toBe("done");
    expect(j.lines.map((l) => l.text)).toEqual(["Một", "Hai"]);
    expect(j.shots.map((s) => [s.kind, s.start, s.end])).toEqual([
      ["speaker", 0, 3.2],
      ["speaker", 3.2, 7],
    ]);
    expect(frameFor(j, j.shots[0] as JobShot)?.file).toBe("frame-a.png");
  });

  it("a picture saved waiting for its automatic redraw is drawn once more, without the old flag", () => {
    const job = running(plannedJob());
    const wide = job.frames.find((f) => f.kind === "wide");
    const saved = {
      ...job,
      frames: job.frames.map((f) =>
        f.id === wide?.id ? { ...f, redone: true, check: "unexpected text OPEN" } : f,
      ),
    };
    const loaded = roundTrip(saved);
    const frame = loaded.frames.find((f) => f.id === wide?.id);
    expect(frame).not.toHaveProperty("redone");
    expect(frame?.check).toBeUndefined();
    expect(nextActions(loaded, new Set())).toContainEqual({ kind: "frame", frame: wide?.id });
  });

  it("a picture kept after its automatic redraw keeps its flag", () => {
    const job = running(withStills(plannedJob()));
    const wide = job.frames.find((f) => f.kind === "wide");
    const saved = {
      ...job,
      frames: job.frames.map((f) =>
        f.id === wide?.id ? { ...f, redone: true, check: "unexpected text OPEN" } : f,
      ),
    };
    const frame = roundTrip(saved).frames.find((f) => f.id === wide?.id);
    expect(frame).not.toHaveProperty("redone");
    expect(frame?.check).toBe("unexpected text OPEN");
  });
});

describe("a paid result the app could not save", () => {
  const URL = "https://fal.media/result";
  const MOVING = 1;
  const OTHER_MOTION = "kling-2-5-turbo";
  const twice = (job: VideoJob, step: Parameters<typeof localWorkFailed>[1], id: string) =>
    localWorkFailed(localWorkFailed(job, step, id, "disk full"), step, id, "disk full");
  const actions = (job: VideoJob) => nextActions(job, new Set());

  const pictureAnswered = (): VideoJob => {
    const j = running(plannedJob());
    patch(j.frames, 0, { requestId: "f0", resultUrl: URL });
    return j;
  };

  it("keeps a picture's request, tries saving once more, then fails without sending again", () => {
    const once = localWorkFailed(pictureAnswered(), { frame: "kf:master" }, "f0", "disk full");
    expect(actions(once)).toContainEqual({ kind: "poll-frame", frame: "kf:master" });
    const failed = twice(pictureAnswered(), { frame: "kf:master" }, "f0");
    expect(failed.frames[0]).toMatchObject({ requestId: "f0", resultUrl: URL, error: "disk full" });
    expect(actions(failed).filter((a) => "frame" in a && a.frame === "kf:master")).toEqual([]);
    const settled = settle(failed);
    expect(settled.status).toBe("failed");
    expect(keepsRunnerBusy(settled)).toBe(false);
    expect(resumesOnStart(settled)).toBe(false);
  });

  it("tries saving a failed picture again on resume, with no new request", () => {
    const resumed = running(
      resumeJob(settle(twice(pictureAnswered(), { frame: "kf:master" }, "f0")), NOW),
    );
    expect(actions(resumed)).toContainEqual({ kind: "poll-frame", frame: "kf:master" });
    expect(actions(resumed)).not.toContainEqual({ kind: "frame", frame: "kf:master" });
  });

  const clipAnswered = (): VideoJob => {
    const j = readyForShots();
    patch(j.shots, MOVING, { state: "rendering", requestId: "c1", resultUrl: URL, model: "wan-3" });
    return j;
  };

  it("keeps a moving clip's request through two failures and never sends it again", () => {
    const failed = twice(clipAnswered(), { shot: MOVING }, "c1");
    expect(failed.shots[MOVING]).toMatchObject({
      state: "failed",
      requestId: "c1",
      resultUrl: URL,
    });
    const forShot = actions(failed).filter((a) => "index" in a && a.index === MOVING);
    expect(forShot).toEqual([]);
  });

  it("Thử lại with the model it was made with saves it again for nothing", () => {
    const failed = settle(twice(clipAnswered(), { shot: MOVING }, "c1"));
    const madeWith = failed.shots[MOVING]?.model;
    const retried = retryShot(failed, MOVING, NOW, undefined, madeWith);
    expect(retried.shots[MOVING]).toMatchObject({ requestId: "c1", resultUrl: URL });
    expect(actions(running(retried))).toContainEqual({ kind: "poll-shot", index: MOVING });
    expect(retryPriceUsd(failed, MOVING, NO_MEASURED_RATES, undefined, madeWith)).toBe(0);
    expect(costToFinishUsd(failed, NO_MEASURED_RATES)).toBe(
      costToFinishUsd(clipAnswered(), NO_MEASURED_RATES),
    );
  });

  it("Thử lại with another model or a wish asks for a new clip at its price", () => {
    const failed = settle(twice(clipAnswered(), { shot: MOVING }, "c1"));
    const remade = retryShot(failed, MOVING, NOW, undefined, OTHER_MOTION);
    expect(remade.shots[MOVING]).toMatchObject({ state: "queued", requestId: undefined });
    expect(
      retryPriceUsd(failed, MOVING, NO_MEASURED_RATES, undefined, OTHER_MOTION),
    ).toBeGreaterThan(0);
    const noted = retryShot(failed, MOVING, NOW, "calmer", failed.shots[MOVING]?.model);
    expect(noted.shots[MOVING]).toMatchObject({ state: "queued", requestId: undefined });
  });

  const speakingAnswered = (): VideoJob => {
    const j = readyForShots();
    j.segments = j.segments?.map((g, i) =>
      i === 0 ? { ...g, state: "rendering", requestId: "g1", resultUrl: URL, model: "wan-3" } : g,
    );
    return j;
  };
  const firstSegmentId = (j: VideoJob) => j.segments?.[0]?.id as string;
  const speakingShot = (j: VideoJob) => j.segments?.[0]?.shots[0] as number;

  it("Thử lại on a speaking line keeps its paid clip unless the model or a wish changes", () => {
    const id = firstSegmentId(speakingAnswered());
    const failed = settle(twice(speakingAnswered(), { segment: id }, "g1"));
    const shot = speakingShot(failed);
    const same = retryShot(failed, shot, NOW, undefined, "wan-3");
    expect(same.segments?.[0]).toMatchObject({ requestId: "g1", resultUrl: URL });
    expect(actions(running(same))).toContainEqual({ kind: "poll-segment", segment: id });
    expect(retryPriceUsd(failed, shot, NO_MEASURED_RATES, undefined, "wan-3")).toBe(0);
    const other = retryShot(failed, shot, NOW, undefined, "minimax-h3-max");
    expect(other.segments?.[0]).toMatchObject({ state: "queued", requestId: undefined });
    const noted = retryShot(failed, shot, NOW, "slower", "wan-3");
    expect(noted.segments?.[0]).toMatchObject({ state: "queued", requestId: undefined });
  });

  it("resuming a video keeps the paid clip and fetches it again", () => {
    const resumed = resumeJob(stopJob(twice(clipAnswered(), { shot: MOVING }, "c1"), NOW), NOW);
    expect(resumed.shots[MOVING]).toMatchObject({ state: "rendering", requestId: "c1" });
  });

  it("keeps a voice sample's request, and resuming fetches it again", () => {
    const j = running(plannedJob());
    j.voices = j.voices?.map((v, i) =>
      i === 0 ? { ...v, ready: false, requestId: "v1", resultUrl: URL } : v,
    );
    const failed = settle(twice(j, { voice: "a" }, "v1"));
    expect(failed.status).toBe("failed");
    expect(failed.voices?.[0]).toMatchObject({ requestId: "v1", resultUrl: URL });
    expect(actions(failed).some((a) => a.kind.endsWith("voice"))).toBe(false);
    expect(actions(running(resumeJob(failed, NOW)))).toContainEqual({
      kind: "poll-voice",
      voice: "a",
    });
  });

  it("drops a sound whose result cannot be saved twice, without buying it again", () => {
    const j = readyForShots({
      sounds: [
        {
          id: "rain",
          role: "ambience",
          text: "rain",
          seconds: 4,
          loop: true,
          attempts: 0,
          requestId: "s1",
          resultUrl: URL,
        },
      ],
    });
    const once = localWorkFailed(j, { sound: "rain" }, "s1", "disk full");
    expect(actions(once)).toContainEqual({ kind: "poll-sound", sound: "rain" });
    const dropped = twice(j, { sound: "rain" }, "s1");
    expect(dropped.sounds?.[0]?.dropped).toBe(true);
    expect(actions(dropped).some((a) => a.kind.endsWith("sound"))).toBe(false);
  });

  const soundAnswered = (): VideoJob =>
    readyForShots({
      sounds: [
        {
          id: "rain",
          role: "ambience",
          text: "rain",
          seconds: 4,
          loop: true,
          attempts: 0,
          requestId: "s1",
          resultUrl: URL,
        },
      ],
    });
  const voiceAnswered = (): VideoJob => {
    const j = running(plannedJob());
    j.voices = j.voices?.map((v, i) =>
      i === 0 ? { ...v, ready: false, requestId: "v1", resultUrl: URL } : v,
    );
    return j;
  };
  const answeredSteps = (): [VideoJob, JobStep, string][] => [
    [pictureAnswered(), { frame: "kf:master" }, "f0"],
    [clipAnswered(), { shot: MOVING }, "c1"],
    [speakingAnswered(), { segment: firstSegmentId(speakingAnswered()) }, "g1"],
    [voiceAnswered(), { voice: "a" }, "v1"],
    [soundAnswered(), { sound: "rain" }, "s1"],
  ];
  const touches = (job: VideoJob, step: JobStep) =>
    actions(job).filter((a) => Object.values(a).includes(Object.values(step)[0]));

  it("gives up a step whose paid result is gone: no request kept and nothing sent by itself", () => {
    for (const [job, step] of answeredSteps()) {
      const gaveUp = stepGaveUp(job, step, "gone");
      expect(sentRequests(gaveUp)).toEqual([]);
      expect(touches(gaveUp, step)).toEqual([]);
    }
  });

  it("prices a given-up clip, where the kept one cost nothing to finish", () => {
    const kept = twice(clipAnswered(), { shot: MOVING }, "c1");
    const gaveUp = stepGaveUp(kept, { shot: MOVING }, "gone");
    const shot = gaveUp.shots[MOVING] as JobShot;
    expect(costToFinishUsd(gaveUp, NO_MEASURED_RATES)).toBeCloseTo(
      (costToFinishUsd(kept, NO_MEASURED_RATES) ?? 0) +
        shotEstimateUsd(gaveUp, shot, NO_MEASURED_RATES),
    );
    expect(shotEstimateUsd(gaveUp, shot, NO_MEASURED_RATES)).toBeGreaterThan(0);
  });

  const unread = (job: VideoJob): VideoJob =>
    JSON.parse(JSON.stringify(job), (k, v) => (k === "resultUrl" ? undefined : v));

  it("frees the place of a step that failed with its request kept", () => {
    for (const [job, step, id] of answeredSteps()) {
      const failed = twice(unread(job), step, id);
      expect(requestsInFlight(failed)).toEqual([]);
      expect(keepsRunnerBusy(stopJob(failed, NOW))).toBe(false);
    }
  });

  const requestOf = (job: VideoJob, step: JobStep) =>
    "frame" in step
      ? job.frames.find((f) => f.id === step.frame)?.requestId
      : "shot" in step
        ? job.shots[step.shot]?.requestId
        : "segment" in step
          ? job.segments?.find((g) => g.id === step.segment)?.requestId
          : "voice" in step
            ? job.voices?.find((v) => v.characterId === step.voice)?.requestId
            : undefined;

  const freelyRetried = (): [VideoJob, JobStep, string][] =>
    answeredSteps()
      .filter(([, step]) => !("sound" in step))
      .map(([job, step, id]) => [
        running(resumeJob({ ...twice(job, step, id), status: "failed" }, NOW)),
        step,
        id,
      ]);

  it("tries a kept request once more for free, polling it, never sending", () => {
    for (const [resumed, step] of freelyRetried()) {
      const offered = touches(resumed, step);
      expect(offered.length).toBeGreaterThan(0);
      expect(offered.every((a) => a.kind.startsWith("poll-"))).toBe(true);
    }
  });

  it("gives the step up when the free try fails on this machine again", () => {
    for (const [resumed, step, id] of freelyRetried()) {
      const lost = localWorkFailed(resumed, step, id, "disk full");
      expect(requestOf(lost, step)).toBeUndefined();
      expect(sentRequests(lost)).toEqual([]);
      expect(touches(lost, step)).toEqual([]);
    }
  });

  it("never buys by itself when the provider fails the free try", () => {
    for (const [resumed, step] of freelyRetried()) {
      const refused = stepReportedFailure(resumed, step, "Runner crashed");
      expect(requestOf(refused, step)).toBeUndefined();
      expect(sentRequests(refused)).toEqual([]);
      expect(touches(refused, step)).toEqual([]);
    }
  });

  it("prices the clip once its free try has failed", () => {
    const resumed = running(
      resumeJob({ ...twice(clipAnswered(), { shot: MOVING }, "c1"), status: "failed" }, NOW),
    );
    const refused = stepReportedFailure(resumed, { shot: MOVING }, "Runner crashed");
    expect(costToFinishUsd(refused, NO_MEASURED_RATES)).toBeGreaterThan(
      costToFinishUsd(resumed, NO_MEASURED_RATES) ?? 0,
    );
  });

  it("never touches a step that has moved on to another request", () => {
    const j = clipAnswered();
    expect(localWorkFailed(j, { shot: MOVING }, "older", "disk full")).toEqual(j);
  });
});

describe("an account the provider refuses", () => {
  const T0 = Date.parse(NOW);
  const REASON = "User is locked. Reason: Exhausted balance.";
  const answered = (status: number) => Object.assign(new Error(REASON), { status });
  const ready = () => running(withStills(plannedJob()));
  const firstSegment = (job: VideoJob) => job.segments?.[0] as JobSegment;
  const sendsSegment = (job: VideoJob, id: string) =>
    nextActions(job, new Set()).some((a) => a.kind === "submit-segment" && a.segment === id);

  it("fails the clip at once with a plain message, keeping the provider's words for the log", () => {
    const job = ready();
    const id = firstSegment(job).id;
    expect(firstSegment(job)).toMatchObject({ state: "queued", retried: false });
    const refused = stepThrew(job, { segment: id }, answered(403), T0);
    expect(firstSegment(refused)).toMatchObject({ state: "failed", error: ACCOUNT_REFUSED });
    expect(firstSegment(refused).mishaps).toEqual([
      expect.objectContaining({ kind: "account", detail: REASON }),
    ]);
    expect(sendsSegment(refused, id)).toBe(false);
    expect(refused.offline).toBeUndefined();
  });

  it("sends the clip again when the operator retries", () => {
    const job = ready();
    const segment = firstSegment(job);
    const refused = stepThrew(job, { segment: segment.id }, answered(403), T0);
    const retried = retryShot({ ...refused, status: "failed" }, segment.speakerShot as number, NOW);
    expect(firstSegment(retried)).toMatchObject({ state: "queued", error: undefined });
  });

  it("leaves a refused request and a provider failure on their old path", () => {
    const job = ready();
    const id = firstSegment(job).id;
    const unprocessable = firstSegment(stepThrew(job, { segment: id }, answered(422), T0));
    expect(unprocessable).toMatchObject({ state: "queued", retried: true });
    expect(unprocessable.mishaps?.map((m) => m.kind)).not.toContain("account");
    const busy = stepThrew(job, { segment: id }, answered(500), T0);
    expect(busy.offline).toBeDefined();
    expect(firstSegment(busy).state).toBe("queued");
  });
});
