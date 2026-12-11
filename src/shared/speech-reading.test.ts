import { describe, expect, it } from "vitest";
import { inUseItems } from "./cost/charges";
import { withInUsePaid } from "./cost/charges.fixture";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { stepEstimates } from "./cost/estimate";
import { segmentStep } from "./cost/speech-cost";
import type { Asset, VoiceTake } from "./ipc";
import { finished, NOW, plannedJob, running, withMovingWide, withStills } from "./job.fixture";
import { AUTO_MODELS } from "./models";
import { redoTargets } from "./redo-targets";
import { reconcileJob, withSending } from "./request-reconcile";
import { LINES } from "./shot-list.fixture";
import { heardOf, type JobSegment, speechSegments, speechTimeline, withSegments } from "./speech";
import { readerOf } from "./speech-reading";
import { usedModels } from "./used-models";
import { applyFix, fixPriceUsd, retryPriceUsd } from "./video-fix";
import {
  localWorkFailed,
  narratorWhoCannotRead,
  nextActions,
  resumeJob,
  retryShot,
  runThrough,
  type VideoJob,
  withSpeech,
  withVoicesChosen,
} from "./video-job";
import { voiceModel } from "./voice-models";
import type { VoiceChoice } from "./voice-step";
import { pinnedVoiceChoice } from "./voice-takes";

const LATER = "2026-11-25T11:00:00.000Z";
const OFF_SCREEN_SHOT = 3;
const OFF_SCREEN_SEGMENT = "line-3-1";

function offScreenLastLine() {
  const given = withMovingWide();
  return {
    ...given,
    shots: [
      ...(given.shots ?? []).slice(0, 3),
      {
        n: 4,
        type: "detail" as const,
        line: 3,
        text: LINES[2]?.text,
        visual: "On the bamboo mat beside the teapot.",
        product: "Trà Hoa Sen",
        why: "C12",
        hold: 1,
        picture: "tea",
        route: "still-move" as const,
        motion: null,
      },
    ],
  };
}

const elevenVoice = (characterId: string): VoiceChoice => ({
  characterId,
  text: `Giọng của ${characterId}`,
  character: {},
  file: `${characterId.repeat(64)}.mp3`,
  ready: true,
  model: "eleven-v4",
  preset: "Aria",
});

const oldVoice = (characterId: string): VoiceChoice => {
  const { preset: _, ...rest } = elevenVoice(characterId);
  return { ...rest, model: "gemini-flash" };
};

function staged(voice: (characterId: string) => VoiceChoice): VideoJob {
  const { voices: _, voicesKept: __, ...open } = plannedJob(AUTO_MODELS, offScreenLastLine());
  return withVoicesChosen(open, [voice("a"), voice("b")]);
}

const segmentOf = (job: VideoJob, id = OFF_SCREEN_SEGMENT) =>
  job.segments?.find((s) => s.id === id) as JobSegment;

const ways = (job: VideoJob) => (job.segments ?? []).map((s) => s.way ?? "clip");

function made(job: VideoJob): VideoJob {
  const done = finished(job);
  const segments = (done.segments ?? []).map((s) =>
    s.way === "read"
      ? { ...s, model: "eleven-v4", seconds: undefined, clip: `speech-${s.id}.mp3`, costUsd: 0.003 }
      : s,
  );
  const heard = heardOf(segments) ?? [];
  const { dialogueSec } = speechTimeline(heard, done.lines.length);
  return withInUsePaid({ ...done, segments, dialogueSec });
}

describe("which lines are read by a voice model", () => {
  it("a line whose speaker is off screen is read; lines with the speaker on screen are spoken as before", () => {
    expect(ways(staged(elevenVoice))).toEqual(["clip", "clip", "read"]);
  });

  it("an old made voice with no model recorded keeps the off-screen line spoken by the video model", () => {
    expect(ways(staged(oldVoice))).toEqual(["clip", "clip", "clip"]);
  });

  it("a line whose speaker has no picture is kept when it can be read and left out when it cannot", () => {
    const shots = [
      { index: 0, lineIndex: 0, kind: "detail" as const, characterId: null, text: "Trà ngon." },
    ];
    const plan = (readable: boolean) =>
      speechSegments(
        [{ characterId: "a" }],
        shots,
        () => "unused",
        () => null,
        undefined,
        () => readable,
      );
    expect(plan(true)).toMatchObject([{ way: "read", frame: "", shots: [0] }]);
    expect(plan(false)).toEqual([]);
  });

  it("a segment already sent or made keeps its way; one not sent yet follows the plan", () => {
    const [planned] = speechSegments(
      [{ characterId: "a" }],
      [{ index: 0, lineIndex: 0, kind: "detail", characterId: null, text: "Trà ngon." }],
      () => "unused",
      () => "portrait",
      undefined,
      () => true,
    );
    const before: JobSegment = {
      ...(planned as JobSegment),
      way: undefined,
      state: "rendering",
      requestId: "req-1",
      model: "wan-3",
      retried: false,
      failures: 0,
    };
    expect(withSegments([before], [planned as JobSegment])[0]?.way).toBeUndefined();
    const unsent: JobSegment = { ...before, state: "queued", requestId: undefined };
    expect(withSegments([unsent], [planned as JobSegment])[0]?.way).toBe("read");
  });

  it("a video whose speech was made before this build is fixed without reading any of its lines", () => {
    const before = made(plannedJob(AUTO_MODELS, offScreenLastLine()));
    const readable = {
      ...before,
      voices: before.voices?.map((v) => ({ ...v, model: "eleven-v4", preset: "Aria" })),
    };
    const fixed = applyFix(readable, [{ op: "redo_shot", shot: 1 }], LATER);
    expect(ways(fixed)).toEqual(["clip", "clip", "clip"]);
    expect(fixed.segments?.every((s) => s.state === "done")).toBe(true);
  });
});

describe("a video whose speaker is never seen", () => {
  const unseen = (voice: (characterId: string) => VoiceChoice): VideoJob => {
    const { voices: _, voicesKept: __, ...open } = plannedJob(AUTO_MODELS, offScreenLastLine());
    return withVoicesChosen(withSpeech({ ...open, speechReadOnly: true }), [
      voice("a"),
      voice("b"),
    ]);
  };
  const clipsSent = (job: VideoJob) =>
    nextActions(job, new Set()).filter(
      (a) => a.kind === "submit-segment" && !segmentOf(job, a.segment).way,
    );

  it("reads every line, never a speaking clip", () => {
    const job = unseen(elevenVoice);
    expect(ways(job)).toEqual(["read", "read", "read"]);
    expect(narratorWhoCannotRead(job)).toBeNull();
  });

  it.each([
    ["one video started", resumeJob],
    ["a batch started", runThrough],
  ])(
    "%s after the voice changed to a take that cannot read refuses to start and sends no clip",
    (_, start) => {
      const changed = withVoicesChosen(withStills(unseen(elevenVoice)), [
        oldVoice("a"),
        oldVoice("b"),
      ]);
      expect(ways(changed)).toEqual(["read", "read", "read"]);
      expect(narratorWhoCannotRead(changed)).toBe("a");
      const started = running(start(changed, LATER));
      expect(nextActions(started, new Set()).some((a) => a.kind === "submit-segment")).toBe(false);
      expect(clipsSent(started)).toEqual([]);
    },
  );

  it("a video of a seen speaker keeps lip-synced lines when its voice cannot read", () => {
    expect(narratorWhoCannotRead(staged(oldVoice))).toBeNull();
    expect(ways(staged(oldVoice))).toEqual(["clip", "clip", "clip"]);
  });
});

describe("the voice that reads", () => {
  const character = (voiceSample: string, voiceTakes: VoiceTake[] = []) =>
    ({ id: "a", voiceSample, voiceTakes }) as Pick<Asset, "id" | "voiceSample" | "voiceTakes">;
  const at = "2026-12-03T10:00:00.000Z";

  it("an upload is read by HeyGen Voice from the sample; a made take by its own model and preset", () => {
    const upload = `upload-${"b".repeat(64)}.mp3`;
    expect(readerOf(pinnedVoiceChoice(character(upload), "Giọng nữ", {}) ?? undefined)).toEqual({
      kind: "uploaded",
      model: "heygen",
      sample: upload,
    });
    const take = `${"a".repeat(64)}.mp3`;
    const made = pinnedVoiceChoice(
      character(take, [
        { file: take, source: "made", model: "minimax-hd", preset: "Calm_Woman", text: "Ấm", at },
      ]),
      "Giọng nữ",
      {},
    );
    expect(readerOf(made ?? undefined)).toMatchObject({
      kind: "made",
      reading: { model: "minimax-hd", preset: "Calm_Woman", text: "Ấm" },
    });
  });

  it("a take made before models were recorded cannot read", () => {
    const take = `${"a".repeat(64)}.mp3`;
    const old = pinnedVoiceChoice(
      character(take, [{ file: take, source: "made", preset: "Kore", at }]),
      "Giọng nữ",
      {},
    );
    expect(readerOf(old ?? undefined)).toBeNull();
  });
});

describe("making a reading", () => {
  it("is sent before the pictures are drawn and before the voice sample exists", () => {
    const job = running({
      ...staged(elevenVoice),
      voices: staged(elevenVoice).voices?.map((v) => ({ ...v, ready: false, toMake: true })),
      voicesKept: true,
    });
    const segmentsSent = nextActions(job, new Set()).filter((a) => a.kind === "submit-segment");
    expect(segmentsSent).toEqual([{ kind: "submit-segment", segment: OFF_SCREEN_SEGMENT }]);
  });

  it("sent before a restart is attached by its mark from its own request, never sent again", () => {
    const job = running({ ...staged(elevenVoice), voicesKept: true });
    const marked = withSending(job, { segment: OFF_SCREEN_SEGMENT }, "mark-3", 0);
    const { job: back } = reconcileJob(marked, [
      {
        at: NOW,
        requestId: "req-read",
        purpose: "speech-read",
        sessionId: "s",
        scriptId: "x",
        segment: OFF_SCREEN_SEGMENT,
        attempt: "mark-3",
        model: "eleven-v4",
      },
    ]);
    expect(segmentOf(back)).toMatchObject({ state: "rendering", requestId: "req-read" });
    expect(nextActions(back, new Set())).toContainEqual({
      kind: "poll-segment",
      segment: OFF_SCREEN_SEGMENT,
    });
  });
});

describe("the price and the models of a reading", () => {
  it("is its words at the voice model's price on its own row, without seconds", () => {
    const job = staged(elevenVoice);
    const row = stepEstimates(job, NO_MEASURED_RATES).find(
      (s) => s.key === segmentStep(OFF_SCREEN_SEGMENT),
    );
    expect(row).toMatchObject({ label: "Đoạn 3: Lồng tiếng", quantity: "" });
    expect(row?.usd).toBeCloseTo((LINES[2]?.text.length ?? 0) * (0.08 / 1000));
  });

  it("is paid as a voice and listed under the voice models", () => {
    const job = made(staged(elevenVoice));
    const item = inUseItems(job).find((i) => i.step === segmentStep(OFF_SCREEN_SEGMENT));
    expect(item?.kind).toBe("voice");
    expect(usedModels(job).find((u) => u.kind === "voice")?.names).toContain(
      voiceModel("eleven-v4").name,
    );
    expect(usedModels(job).find((u) => u.kind === "speech")?.names).toEqual(["Wan 3.0"]);
  });
});

describe("redoing a scene whose line is read", () => {
  const job = () => made(staged(elevenVoice));

  it("offers the voice first, and only on scenes of a read line", () => {
    const done = job();
    expect(redoTargets(done, done.shots[OFF_SCREEN_SHOT] as never)[0]).toBe("voice");
    expect(redoTargets(done, done.shots[0] as never)).not.toContain("voice");
  });

  it("the voice remakes only the reading, at the reading's price", () => {
    const done = job();
    const change = { op: "redo_voice" as const, shot: OFF_SCREEN_SHOT };
    const fixed = applyFix(done, [change], LATER);
    expect(fixed.segments?.map((s) => s.state)).toEqual(["done", "done", "queued"]);
    expect(fixed.shots.filter((s) => s.state === "done" && s.clip).length).toBeGreaterThan(0);
    expect(fixed.shots[1]?.clip).toBe(done.shots[1]?.clip);
    expect(fixPriceUsd(done, [change], LATER, NO_MEASURED_RATES)).toBeCloseTo(
      (LINES[2]?.text.length ?? 0) * (0.08 / 1000),
    );
  });

  it("a new picture of the speaker remakes the scenes that show them, never the reading", () => {
    const done = job();
    const frame = segmentOf(done).frame;
    const fixed = applyFix(done, [{ op: "redo_still", frame }], LATER);
    expect(segmentOf(fixed).state).toBe("done");
    expect(fixed.segments?.some((s) => s.state === "queued")).toBe(true);
  });
});

describe("a paid reading whose result could not be used on this machine", () => {
  const READ_URL = "https://example.invalid/read.mp3";
  const answered = (): VideoJob => {
    const job = staged(elevenVoice);
    return {
      ...job,
      status: "running",
      segments: job.segments?.map((s) =>
        s.id === OFF_SCREEN_SEGMENT
          ? {
              ...s,
              state: "rendering",
              model: "eleven-v4",
              requestId: "req-read",
              resultUrl: READ_URL,
            }
          : s,
      ),
    };
  };

  it("keeps its result through two failures, and Thử lại redoes only the work on it, at no cost", () => {
    const fail = (job: VideoJob) =>
      localWorkFailed(job, { segment: OFF_SCREEN_SEGMENT }, "req-read", "disk full");
    expect(segmentOf(fail(answered()))).toMatchObject({ state: "rendering", resultUrl: READ_URL });
    const failed = { ...fail(fail(answered())), status: "failed" as const };
    expect(segmentOf(failed)).toMatchObject({
      state: "failed",
      requestId: "req-read",
      resultUrl: READ_URL,
    });
    const again = { ...retryShot(failed, OFF_SCREEN_SHOT, LATER), status: "running" as const };
    expect(segmentOf(again)).toMatchObject({ state: "rendering", requestId: "req-read" });
    const actions = nextActions(again, new Set());
    expect(actions).toContainEqual({ kind: "poll-segment", segment: OFF_SCREEN_SEGMENT });
    expect(actions).not.toContainEqual({ kind: "submit-segment", segment: OFF_SCREEN_SEGMENT });
    expect(retryPriceUsd(failed, OFF_SCREEN_SHOT, NO_MEASURED_RATES)).toBe(0);
  });
});
