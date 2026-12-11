import { describe, expect, it } from "vitest";
import { withInUsePaid } from "./cost/charges.fixture";
import { NO_MEASURED_RATES } from "./cost/clip-rates";
import { shotEstimateUsd } from "./cost/estimate";
import { madeByStillEndpoint } from "./image-models";
import { finished, NOW, plannedJob, running, withStills } from "./job.fixture";
import {
  motionAttempt,
  segmentPrompt,
  shotAskedSec,
  shotModelId,
  speechAttempt,
  withModelsPassedOver,
} from "./model-requests";
import { AUTO_MODELS, seriesModels } from "./models";
import { sharedPicture } from "./shared-material";
import { usedModels } from "./used-models";
import { applyFix, FixError, fixPriceUsd, retryPriceUsd } from "./video-fix";
import {
  frameModelId,
  migrateJob,
  retryShot,
  speechChoice,
  stillModelId,
  type VideoJob,
} from "./video-job";
import { motionSide, motionUsd, videoModel } from "./video-models";

const MOVING = 1;

const OPENS_ON_IMAGE_1 =
  "The scene, the people, their clothes, the light and the framing are exactly those of Image 1, and the clip opens on that picture.";
const VOICE_OF_AUDIO_1 =
  "The speaker's voice is the voice heard in Audio 1, with the same timbre, pitch, age and accent. Audio 1 is only a sample of that voice: never repeat its words.";

const firstSegment = (job: VideoJob) => job.segments?.[0] as NonNullable<VideoJob["segments"]>[0];

describe("the speaking prompt names the inputs the way each model reads them", () => {
  it("Wan and MiniMax keep the prompt they were tuned on", () => {
    const job = plannedJob();
    for (const id of ["wan-3", "minimax-h3-max"]) {
      const prompt = segmentPrompt(job, firstSegment(job), videoModel(id));
      expect(prompt).toContain(OPENS_ON_IMAGE_1);
      expect(prompt).toContain(VOICE_OF_AUDIO_1);
    }
  });

  it("Seedance and Vidu read their own reference names", () => {
    const job = plannedJob();
    const seedance = segmentPrompt(job, firstSegment(job), videoModel("seedance-2-5"));
    expect(seedance).toContain("@Image1");
    expect(seedance).toContain("@Audio1");
    expect(seedance).not.toContain("Image 1");
    const vidu = segmentPrompt(job, firstSegment(job), videoModel("vidu-q4"));
    expect(vidu).toContain("[@reference_image_1]");
    expect(vidu).toContain("[reference_audio_1]");
  });
});

describe("a prompt too long for the chosen model", () => {
  it("moves on to the next model and remembers why", () => {
    const job = { ...plannedJob(), models: { ...AUTO_MODELS, motion: "kling-2-5-turbo" as const } };
    const long = "x".repeat(3000);
    const shot = { ...(job.shots[MOVING] as VideoJob["shots"][number]), note: long };
    const attempt = motionAttempt(job, shot);
    expect(attempt.longPrompt).toEqual(["kling-2-5-turbo"]);
    expect(attempt.model?.id).toBe("wan-3");
  });
});

describe("a speaking line that the chosen model refused", () => {
  it("goes to Wan, then MiniMax, and fails after that", () => {
    const job = { ...plannedJob(), models: { ...AUTO_MODELS, speech: "seedance-2-5" as const } };
    const segment = firstSegment(job);
    expect(speechAttempt(job, segment).model?.id).toBe("seedance-2-5");
    const once = { ...segment, rejectedModels: ["seedance-2-5"] };
    expect(speechAttempt(job, once).model?.id).toBe("wan-3");
    const all = { ...segment, rejectedModels: ["seedance-2-5", "wan-3", "minimax-h3-max"] };
    expect(speechAttempt(job, all).model).toBeNull();
  });

  it("a voice sample too short for the model sends the line to the next one and says why", () => {
    const job = { ...plannedJob(), models: { ...AUTO_MODELS, speech: "vidu-q4" as const } };
    const passed = withModelsPassedOver(firstSegment(job), ["vidu-q4"], "voice-short", NOW);
    expect(speechAttempt(job, passed).model?.id).toBe("wan-3");
    expect(passed.mishaps?.at(-1)).toMatchObject({ kind: "voice-short", model: "vidu-q4" });
  });

  it("Thử lại starts the line again with a clean slate", () => {
    const job = running(withStills(plannedJob()));
    const failed = {
      ...job,
      segments: job.segments?.map((s, i) =>
        i === 0
          ? {
              ...s,
              state: "failed" as const,
              error: "x",
              rejectedModels: ["wan-3", "minimax-h3-max"],
              atLeastSec: 30,
            }
          : s,
      ),
    };
    const index = firstSegment(failed).shots[0] as number;
    const again = firstSegment(retryShot(failed, index, NOW));
    expect(again.state).toBe("queued");
    expect(again.rejectedModels).toBeUndefined();
    expect(again.atLeastSec).toBeUndefined();
    const onSeedance = firstSegment(retryShot(failed, index, NOW, undefined, "seedance-2-5"));
    expect(speechChoice(failed, onSeedance)).toBe("seedance-2-5");
    expect(() => retryShot(failed, index, NOW, undefined, "kling-4")).toThrow();
  });
});

describe("jobs saved with one video model", () => {
  it("make both speaking and moving shots on that model, and drop unknown models", () => {
    const saved = {
      ...JSON.parse(JSON.stringify(plannedJob())),
      version: 3,
      models: { image: "gpt-image", video: "minimax-h3-max" },
      ownModels: { video: "minimax-h3-max", image: "retired-model" },
    };
    const job = migrateJob(saved);
    expect(job.models).toEqual({
      image: "gpt-image",
      speech: "minimax-h3-max",
      motion: "minimax-h3-max",
      sound: "sound-effects-v3",
    });
    expect(job.ownModels).toEqual({ speech: "minimax-h3-max", motion: "minimax-h3-max" });
  });
});

describe.each([
  ["flux-3", "FLUX 3", "flux-3-1", "blackforestlabs/flux-3/edit-image"],
  ["nano-banana-pro", "Nano Banana Pro", "nano-banana-3", "fal-ai/nano-banana-pro/edit"],
  ["nano-banana-2-1", "Nano Banana 2.1", "nano-banana-3", "google/nano-banana-2.1/edit"],
] as const)("pictures chosen on %s before %s was retired", (retired, name, current, endpoint) => {
  const savedOnRetired = (job: VideoJob) =>
    migrateJob({
      ...JSON.parse(JSON.stringify(job)),
      models: { ...AUTO_MODELS, image: retired },
      ownModels: { image: retired },
      frames: job.frames.map((f, i) => (i === 0 ? { ...f, pick: retired } : f)),
    });

  it("are made with the model that replaced it from a saved series, video or scene choice", () => {
    expect(seriesModels({ image: retired })).toEqual({ image: current });
    const job = savedOnRetired(done());
    expect(job.models?.image).toBe(current);
    expect(job.ownModels).toEqual({ image: current });
    expect(job.frames.map((f) => stillModelId(job, f))).toEqual(job.frames.map(() => current));
    const frame = job.frames.find((f) => f.source === "generated") ?? job.frames[0];
    const id = frame?.id as string;
    const redone = applyFix(job, [{ op: "redo_still", frame: id, model: retired }], NOW);
    expect(redone.frames.find((f) => f.id === id)?.pick).toBe(current);
  });

  it("keep the old name and endpoint for a picture it already made, and a redraw uses the new model", () => {
    const made = done();
    const drawn = { source: "generated" as const, file: "still.png", model: retired };
    const job = { ...made, frames: made.frames.map((f, i) => (i === 0 ? { ...f, ...drawn } : f)) };
    expect(usedModels(job).find((u) => u.kind === "image")?.names).toEqual([name]);
    expect(madeByStillEndpoint(retired)).toBe(endpoint);
    expect(stillModelId(job, job.frames[0] as VideoJob["frames"][number])).toBe(current);
  });
});

const done = (): VideoJob =>
  withInUsePaid({
    ...finished(),
    shots: finished().shots.map((s) =>
      s.index === MOVING ? { ...s, clipSec: 1, requestId: "r1" } : s,
    ),
  });

describe("redoing one scene on another model", () => {
  it("prices the redo on that model and makes the scene with it, leaving the video's models", () => {
    const job = done();
    const onVeo = [{ op: "redo_shot" as const, shot: MOVING, model: "veo-3-1" }];
    expect(fixPriceUsd(job, onVeo, NOW, NO_MEASURED_RATES)).toBeCloseTo(
      motionUsd(videoModel("veo-3-1"), 1, NO_MEASURED_RATES),
    );
    const fixed = applyFix(job, onVeo, NOW);
    const shot = fixed.shots[MOVING] as VideoJob["shots"][number];
    expect(shotModelId(fixed, shot)).toBe("veo-3-1");
    expect(shotEstimateUsd(fixed, shot, NO_MEASURED_RATES)).toBeCloseTo(
      motionUsd(videoModel("veo-3-1"), 1, NO_MEASURED_RATES),
    );
    expect(fixed.models).toEqual(job.models);
  });

  it("redraws a picture on another picture model", () => {
    const job = done();
    const frame = job.frames.find((f) => f.source === "generated") ?? job.frames[0];
    const fixed = applyFix(
      job,
      [{ op: "redo_still", frame: frame?.id as string, model: "seedream-5-5" }],
      NOW,
    );
    const redone = fixed.frames.find((f) => f.id === frame?.id);
    expect(redone && frameModelId(fixed, redone)).toBe("seedream-5-5");
  });

  it("refuses a model that cannot make that kind of scene", () => {
    const wrong = [{ op: "redo_shot" as const, shot: MOVING, model: "gpt-image" }];
    expect(() => applyFix(done(), wrong, NOW)).toThrow(FixError);
  });
});

const lasting = (job: VideoJob, seconds: number): VideoJob => ({
  ...job,
  shots: job.shots.map((s) => (s.index === MOVING ? { ...s, start: 0, end: seconds } : s)),
});

const movingShot = (job: VideoJob) => job.shots[MOVING] as VideoJob["shots"][number];

describe("the model priced for a scene is the model that makes it", () => {
  it("a redo whose prompt is too long for the chosen model is priced on the model that will make it", () => {
    const job = done();
    const long = "x".repeat(3000);
    const redo = { op: "redo_shot" as const, shot: MOVING, note: long, model: "kling-2-5-turbo" };
    const fixed = applyFix(job, [redo], NOW);
    expect(motionAttempt(fixed, movingShot(fixed)).model?.id).toBe("wan-3");
    expect(fixPriceUsd(job, [redo], NOW, NO_MEASURED_RATES)).toBeCloseTo(
      motionUsd(videoModel("wan-3"), 1, NO_MEASURED_RATES),
    );
    const failed = {
      ...job,
      shots: job.shots.map((s) =>
        s.index === MOVING ? { ...s, state: "failed" as const, error: "x" } : s,
      ),
    };
    expect(retryPriceUsd(failed, MOVING, NO_MEASURED_RATES, long, "kling-2-5-turbo")).toBeCloseTo(
      motionUsd(videoModel("wan-3"), 1, NO_MEASURED_RATES),
    );
  });

  it("a 9-second moving scene chosen on Veo 3.1 is made and priced on Wan 3.0 at 9 seconds", () => {
    const job = lasting({ ...done(), models: { ...AUTO_MODELS, motion: "veo-3-1" as const } }, 9);
    const shot = movingShot(job);
    expect(shotModelId(job, shot)).toBe("wan-3");
    expect(shotAskedSec(job, shot)).toBe(9);
    expect(shotEstimateUsd(job, shot, NO_MEASURED_RATES)).toBeCloseTo(
      9 * motionSide(videoModel("wan-3")).usdPerSec,
    );
  });

  it("a scene longer than any model in turn makes asks the first model for its longest length", () => {
    const job = lasting({ ...done(), models: { ...AUTO_MODELS, motion: "veo-3-1" as const } }, 40);
    const shot = movingShot(job);
    expect(shotModelId(job, shot)).toBe("veo-3-1");
    expect(shotAskedSec(job, shot)).toBe(8);
  });
});

describe("the models a finished video used", () => {
  it("lists each kind once, with every model that made part of it", () => {
    const job = done();
    const mixed = {
      ...job,
      shots: job.shots.map((s) => (s.index === MOVING ? { ...s, model: "veo-3-1" } : s)),
    };
    const used = usedModels(mixed);
    expect(used.find((u) => u.kind === "motion")?.names).toEqual(["Veo 3.1"]);
    expect(used.find((u) => u.kind === "speech")?.names).toEqual(["Wan 3.0"]);
    expect(used.map((u) => u.kind)).not.toContain("sound");
  });
});

describe("work shared between videos of a series", () => {
  it("is only taken from a video that makes it on the same model", () => {
    const material = (job: VideoJob, id: string): VideoJob => ({
      ...job,
      status: "running",
      seriesId: "s",
      frames: job.frames.map((f, i) => (i === 0 ? { ...f, material: "m1", fresh: false } : f)),
      ...(id === "b" ? { scriptId: "b" } : {}),
    });
    const a = material(running(plannedJob()), "a");
    const b = material(running(plannedJob()), "b");
    const frame = a.frames[0] as VideoJob["frames"][number];
    expect(sharedPicture(a, frame, [a, b])).not.toBe("no");
    const other = { ...b, models: { ...AUTO_MODELS, image: "flux-3-1" as const } };
    expect(sharedPicture(a, frame, [a, other])).toBe("no");
  });
});
