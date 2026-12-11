import { describe, expect, it } from "vitest";
import { plannedJob, running } from "../../shared/job.fixture";
import { rejectedAttemptLine } from "../../shared/prompt-text";
import {
  nextActions,
  settle,
  stillKeptWithFlag,
  stillRefused,
  stillToDrawAgain,
  type VideoJob,
} from "../../shared/video-job";
import {
  characterPeopleProblem,
  FACE_STILL_SHOWN,
  facesWhereNoneBelong,
  type StillCheck,
  scenePeopleProblem,
  stillVerdict,
} from "./still-people";

describe("characterPeopleProblem", () => {
  it("accepts the number of people a planned picture lists", () => {
    expect(characterPeopleProblem({ people: 2, framing: "Medium shot" }, 2)).toBeNull();
    expect(characterPeopleProblem({ people: 2, framing: "Medium shot" }, 3)).toBe(
      "3 people, should be 2",
    );
    expect(characterPeopleProblem({ people: 1 }, 2)).toBe("2 people, should be 1");
    expect(characterPeopleProblem({ people: 2 }, 0)).toBe("0 people, should be 2");
  });

  it("lets a person at the edge of the frame go uncounted", () => {
    expect(characterPeopleProblem({ people: 2, framing: "Medium shot" }, 1)).toBeNull();
  });

  it("keeps one person, or over the shoulder, when the count is unknown", () => {
    expect(characterPeopleProblem({ framing: "Medium close-up" }, 1)).toBeNull();
    expect(characterPeopleProblem({ framing: "Medium close-up" }, 2)).toBe("2 people");
    expect(characterPeopleProblem({ framing: "Over the shoulder of Bà" }, 2)).toBeNull();
    expect(characterPeopleProblem({}, undefined)).toBeNull();
  });
});

describe("scenePeopleProblem", () => {
  it("counts the seated cast in the wide picture", () => {
    expect(scenePeopleProblem({ kind: "wide" }, { people: 2, faces: 2 }, 2)).toBeNull();
    expect(scenePeopleProblem({ kind: "wide" }, { people: 3, faces: 3 }, 2)).toBe(
      "3 people, should be 2",
    );
  });

  it("lets hands into any picture when nobody is on screen, never a face", () => {
    expect(scenePeopleProblem({ kind: "wide" }, { people: 1, faces: 0 }, 0)).toBeNull();
    expect(scenePeopleProblem({ kind: "detail" }, { people: 1, faces: 0 }, 0)).toBeNull();
    expect(scenePeopleProblem({ kind: "detail" }, { people: 1, faces: 1 }, 0)).toBe(
      "1 readable face, should show none",
    );
    expect(scenePeopleProblem({ kind: "wide" }, { people: 2, faces: 2 }, 0)).toBe(
      "2 readable faces, should show none",
    );
  });
});

describe("a flagged picture", () => {
  const face: StillCheck = {
    problem: "1 readable face, should show none",
    facesShown: facesWhereNoneBelong({ kind: "wide" }, { people: 1, faces: 1 }, 0),
  };
  const lettering: StillCheck = { problem: "unexpected text OPEN", facesShown: false };

  const wideOf = (job: VideoJob) => {
    const wide = job.frames.find((f) => f.kind === "wide");
    if (!wide) throw new Error("no master picture");
    return wide;
  };

  function videoMaking(speakerUnseen: boolean): VideoJob {
    const planned = plannedJob();
    return running(speakerUnseen ? { ...planned, speechReadOnly: true } : planned);
  }

  function looked(job: VideoJob, check: StillCheck, autoFix: boolean): VideoJob {
    const frame = wideOf(job);
    const returned = { ...frame, requestId: "r1", resultUrl: "u1" };
    const situation = { redone: Boolean(frame.redone), speakerUnseen: Boolean(job.speechReadOnly) };
    const verdict = stillVerdict(check, { ...situation, autoFix });
    const after =
      verdict === "draw-again"
        ? stillToDrawAgain(returned, check.problem ?? "", "gpt-image")
        : verdict === "refuse"
          ? stillRefused(returned, FACE_STILL_SHOWN)
          : stillKeptWithFlag({ ...returned, file: "wide.png" }, check.problem ?? "", "gpt-image");
    return settle({ ...job, frames: job.frames.map((f) => (f.id === frame.id ? after : f)) });
  }

  const ordersAgain = (job: VideoJob) =>
    nextActions(job, new Set()).some((a) => a.kind === "frame" && a.frame === wideOf(job).id);

  describe("with Tự sửa ảnh off", () => {
    it("is kept with its flag the first time, and nothing new is ordered for it", () => {
      const job = looked(videoMaking(false), lettering, false);
      expect(wideOf(job)).toMatchObject({
        file: "wide.png",
        requestId: "r1",
        check: "unexpected text OPEN",
      });
      expect(ordersAgain(job)).toBe(false);
      expect(job.status).toBe("running");
    });

    it("keeps a face in a video whose people are on screen", () => {
      expect(wideOf(looked(videoMaking(false), face, false)).check).toBe(face.problem);
    });

    it("stops a video whose speaker is never seen at the first face, and asks for the picture again", () => {
      const job = looked(videoMaking(true), face, false);
      expect(job.status).toBe("failed");
      expect(job.error).toBe(FACE_STILL_SHOWN);
      expect(wideOf(job).file).toBeUndefined();
    });

    it("keeps a picture in such a video whose only problem is not a face", () => {
      expect(wideOf(looked(videoMaking(true), lettering, false)).file).toBe("wide.png");
    });
  });

  describe("with Tự sửa ảnh on", () => {
    it("orders the picture once more, telling the model what was wrong", () => {
      const job = looked(videoMaking(false), lettering, true);
      const wide = wideOf(job);
      expect(wide.file).toBeUndefined();
      expect(wide.requestId).toBeUndefined();
      expect(ordersAgain(job)).toBe(true);
      expect(rejectedAttemptLine(wide)).toContain("unexpected text OPEN");
    });

    it("keeps the second flagged picture with its flag and orders nothing more", () => {
      const twice = looked(looked(videoMaking(false), lettering, true), lettering, true);
      expect(wideOf(twice)).toMatchObject({ file: "wide.png", check: "unexpected text OPEN" });
      expect(ordersAgain(twice)).toBe(false);
      expect(twice.status).toBe("running");
    });

    it("draws a face again before refusing it in a video whose speaker is never seen", () => {
      const once = looked(videoMaking(true), face, true);
      expect(once.status).toBe("running");
      expect(ordersAgain(once)).toBe(true);
      const twice = looked(once, face, true);
      expect(twice.status).toBe("failed");
      expect(twice.error).toBe(FACE_STILL_SHOWN);
    });

    it("keeps a second face in a video whose people are on screen", () => {
      const twice = looked(looked(videoMaking(false), face, true), face, true);
      expect(wideOf(twice).check).toBe(face.problem);
      expect(twice.status).toBe("running");
    });
  });
});
