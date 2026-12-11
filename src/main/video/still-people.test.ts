import { describe, expect, it } from "vitest";
import { plannedJob, running } from "../../shared/job.fixture";
import {
  nextActions,
  settle,
  stillKeptWithFlag,
  stillRefused,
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

  function firstLook(check: StillCheck, speakerUnseen: boolean): VideoJob {
    const planned = plannedJob();
    const job = running(speakerUnseen ? { ...planned, speechReadOnly: true } : planned);
    const frame = job.frames.find((f) => f.kind === "wide");
    if (!frame) throw new Error("no master picture");
    const returned = { ...frame, requestId: "r1", resultUrl: "u1" };
    const after =
      stillVerdict(check, speakerUnseen) === "refuse"
        ? stillRefused(returned, FACE_STILL_SHOWN)
        : stillKeptWithFlag({ ...returned, file: "wide.png" }, check.problem ?? "", "gpt-image");
    return settle({ ...job, frames: job.frames.map((f) => (f.id === frame.id ? after : f)) });
  }

  const wideOf = (job: VideoJob) => job.frames.find((f) => f.kind === "wide");

  it("is kept with its flag the first time, and nothing new is ordered for it", () => {
    const job = firstLook({ problem: "unexpected text OPEN", facesShown: false }, false);
    const wide = wideOf(job);
    expect(wide).toMatchObject({
      file: "wide.png",
      requestId: "r1",
      check: "unexpected text OPEN",
    });
    expect(nextActions(job, new Set())).not.toContainEqual(
      expect.objectContaining({ frame: wide?.id }),
    );
    expect(job.status).toBe("running");
  });

  it("keeps a face in a video whose people are on screen", () => {
    expect(wideOf(firstLook(face, false))?.check).toBe(face.problem);
  });

  it("stops a video whose speaker is never seen at the first face, and asks for the picture again", () => {
    const job = firstLook(face, true);
    expect(job.status).toBe("failed");
    expect(job.error).toBe(FACE_STILL_SHOWN);
    expect(wideOf(job)?.file).toBeUndefined();
  });

  it("keeps a picture in such a video whose only problem is not a face", () => {
    expect(stillVerdict({ problem: "unexpected text OPEN", facesShown: false }, true)).toBe("keep");
  });
});
