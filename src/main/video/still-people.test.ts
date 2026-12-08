import { describe, expect, it } from "vitest";
import { plannedJob, running } from "../../shared/job.fixture";
import { settle, stillRefused, stillToDrawAgain, type VideoJob } from "../../shared/video-job";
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

describe("a picture that shows a face twice", () => {
  const face: StillCheck = {
    problem: "1 readable face, should show none",
    facesShown: facesWhereNoneBelong({ kind: "wide" }, { people: 1, faces: 1 }, 0),
  };

  function twoLooks(speakerUnseen: boolean): VideoJob {
    const job = running({ ...plannedJob(), speechReadOnly: true });
    const frame = job.frames.find((f) => f.kind === "wide");
    if (!frame) throw new Error("no master picture");
    expect(stillVerdict(face, frame, speakerUnseen)).toBe("draw-again");
    const drawnAgain = stillToDrawAgain(frame, face.problem ?? "");
    const second = stillVerdict(face, drawnAgain, speakerUnseen);
    const after = second === "refuse" ? stillRefused(drawnAgain, FACE_STILL_SHOWN) : drawnAgain;
    return settle({ ...job, frames: job.frames.map((f) => (f.id === frame.id ? after : f)) });
  }

  it("stops a video whose speaker is never seen and asks for the picture again", () => {
    const job = twoLooks(true);
    expect(job.status).toBe("failed");
    expect(job.error).toBe(FACE_STILL_SHOWN);
    expect(job.frames.find((f) => f.kind === "wide")?.file).toBeUndefined();
  });

  it("keeps the second picture in a video whose people are on screen", () => {
    expect(stillVerdict(face, { redone: true }, false)).toBe("keep");
    expect(twoLooks(false).status).toBe("running");
  });

  it("keeps a second picture whose only problem is not a face", () => {
    expect(
      stillVerdict({ problem: "unexpected text OPEN", facesShown: false }, { redone: true }, true),
    ).toBe("keep");
  });
});
