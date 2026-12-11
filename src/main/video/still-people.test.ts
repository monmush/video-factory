import { describe, expect, it } from "vitest";
import { type SendUnderway, withRedoMaybeBilled } from "../../shared/cost/ceiling";
import { NO_MEASURED_RATES } from "../../shared/cost/clip-rates";
import { frameUsd } from "../../shared/cost/estimate";
import { NOW, plannedJob, running } from "../../shared/job.fixture";
import { rejectedAttemptLine } from "../../shared/prompt-text";
import { sceneNotes } from "../../shared/scene-notes";
import {
  FACE_STILL_SHOWN,
  frameFor,
  localWorkFailed,
  nextActions,
  sentAgainAfterBusy,
  settle,
  stepReportedFailure,
  type VideoJob,
  withFrameRedoDropped,
} from "../../shared/video-job";
import {
  characterPeopleProblem,
  facesWhereNoneBelong,
  type StillCheck,
  scenePeopleProblem,
  stillLooked,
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
  const clean: StillCheck = { problem: null, facesShown: false };

  function videoMaking(speakerUnseen = false): VideoJob {
    const planned = plannedJob();
    return running(speakerUnseen ? { ...planned, speechReadOnly: true } : planned);
  }

  const wideId = (job: VideoJob) => {
    const wide = job.frames.find((f) => f.kind === "wide");
    if (!wide) throw new Error("no master picture");
    return wide.id;
  };

  const frameOf = (job: VideoJob, id: string) => {
    const frame = job.frames.find((f) => f.id === id);
    if (!frame) throw new Error(`no picture ${id}`);
    return frame;
  };

  function looked(
    job: VideoJob,
    check: StillCheck,
    autoFix: boolean,
    {
      frameId = wideId(job),
      file = "returned.png",
      requestId = "r1",
      underway = [] as SendUnderway[],
    } = {},
  ): VideoJob {
    const returned = {
      ...job,
      frames: job.frames.map((f) =>
        f.id === frameId ? { ...f, requestId, resultUrl: `https://x/${requestId}` } : f,
      ),
    };
    const look = { frameId, file, check, autoFix, underway, rates: NO_MEASURED_RATES, at: NOW };
    return settle(stillLooked(returned, look));
  }

  const redrawn = (job: VideoJob, check: StillCheck) =>
    looked(job, check, true, { file: "redo.png", requestId: "r2" });

  const ordersAgain = (job: VideoJob, id = wideId(job)) =>
    nextActions(job, new Set()).some((a) => a.kind === "frame" && a.frame === id);

  const notesOfWide = (job: VideoJob) => {
    const shot = job.shots.find((s) => frameFor(job, s)?.id === wideId(job));
    if (!shot) throw new Error("no scene made from the master picture");
    return sceneNotes(job, shot);
  };

  describe("with Tự sửa ảnh off", () => {
    it("is kept with its flag the first time, and nothing new is ordered for it", () => {
      const job = looked(videoMaking(), lettering, false);
      expect(frameOf(job, wideId(job))).toMatchObject({
        file: "returned.png",
        requestId: "r1",
        check: "unexpected text OPEN",
      });
      expect(ordersAgain(job)).toBe(false);
      expect(job.status).toBe("running");
    });

    it("keeps a face in a video whose people are on screen", () => {
      const job = looked(videoMaking(), face, false);
      expect(frameOf(job, wideId(job)).check).toBe(face.problem);
    });

    it("stops a video whose speaker is never seen at the first face", () => {
      const job = looked(videoMaking(true), face, false);
      expect(job.status).toBe("failed");
      expect(job.error).toBe(FACE_STILL_SHOWN);
      expect(frameOf(job, wideId(job)).file).toBeUndefined();
    });

    it("keeps a picture in such a video whose only problem is not a face", () => {
      const job = looked(videoMaking(true), lettering, false);
      expect(frameOf(job, wideId(job)).file).toBe("returned.png");
    });
  });

  describe("with Tự sửa ảnh on", () => {
    it("orders the picture once more, telling the model what was wrong, and keeps the first", () => {
      const job = looked(videoMaking(), lettering, true);
      const wide = frameOf(job, wideId(job));
      expect(wide.file).toBeUndefined();
      expect(wide.requestId).toBeUndefined();
      expect(wide.firstTake).toMatchObject({ file: "returned.png", requestId: "r1" });
      expect(ordersAgain(job)).toBe(true);
      expect(rejectedAttemptLine(wide)).toContain("unexpected text OPEN");
    });

    it("uses a redo that passes as an unflagged picture and says it was drawn again", () => {
      const job = redrawn(looked(videoMaking(), lettering, true), clean);
      const wide = frameOf(job, wideId(job));
      expect(wide).toMatchObject({ file: "redo.png", requestId: "r2" });
      expect(wide.check).toBeUndefined();
      expect(wide.firstTake).toBeUndefined();
      expect(notesOfWide(job)).toEqual(["GPT Image 2.6 tự thêm chữ vào hình nên đã vẽ lại."]);
    });

    it("keeps the second flagged picture with its flag and orders nothing more", () => {
      const twice = redrawn(looked(videoMaking(), lettering, true), lettering);
      expect(frameOf(twice, wideId(twice))).toMatchObject({
        file: "redo.png",
        check: "unexpected text OPEN",
      });
      expect(ordersAgain(twice)).toBe(false);
      expect(twice.status).toBe("running");
    });

    it("draws a face again before refusing it in a video whose speaker is never seen", () => {
      const once = looked(videoMaking(true), face, true);
      expect(once.status).toBe("running");
      expect(ordersAgain(once)).toBe(true);
      const twice = redrawn(once, face);
      expect(twice.status).toBe("failed");
      expect(twice.error).toBe(FACE_STILL_SHOWN);
    });
  });

  describe("a redo that is not made", () => {
    it("goes back to the first picture with its flag when the switch is turned off before sending", () => {
      const queued = looked(videoMaking(), lettering, true);
      const job = settle(withFrameRedoDropped(queued, wideId(queued), NOW));
      expect(frameOf(job, wideId(job))).toMatchObject({
        file: "returned.png",
        requestId: "r1",
        check: "unexpected text OPEN",
      });
      expect(ordersAgain(job)).toBe(false);
      expect(notesOfWide(job)).toEqual([
        "GPT Image 2.6 tự thêm chữ vào hình, hãy xem lại hình này.",
      ]);
    });

    it("refuses the first picture instead when it showed a face in a video whose speaker is never seen", () => {
      const queued = looked(videoMaking(true), face, true);
      const job = settle(withFrameRedoDropped(queued, wideId(queued), NOW));
      expect(job.status).toBe("failed");
      expect(job.error).toBe(FACE_STILL_SHOWN);
    });

    it("is never ordered again after it timed out or failed, and the first picture is used", () => {
      const queued = looked(videoMaking(), lettering, true);
      const id = wideId(queued);
      const sent = {
        ...queued,
        frames: queued.frames.map((f) => (f.id === id ? { ...f, requestId: "r2" } : f)),
      };
      expect(sentAgainAfterBusy(sent, { frame: id }, "r2", "busy", Date.now())).toBeNull();
      for (const message of ["Ảnh 10 phút không có kết quả", "content_policy_violation"]) {
        const job = settle(stepReportedFailure(sent, { frame: id }, message));
        expect(frameOf(job, id)).toMatchObject({ file: "returned.png", requestId: "r1" });
        expect(ordersAgain(job, id)).toBe(false);
        expect(job.status).toBe("running");
      }
    });
  });

  it("redraws only the picture the money left covers, and keeps the other with its flag", () => {
    const making = videoMaking();
    const [a, b] = making.frames.filter((f) => f.kind !== "product");
    if (!a || !b) throw new Error("two pictures needed");
    const room = frameUsd(making, a) + frameUsd(making, b) / 2;
    const job = { ...making, ceilingUsd: room };
    const both = looked(looked(job, lettering, true, { frameId: a.id }), lettering, true, {
      frameId: b.id,
      requestId: "rb",
    });
    expect(frameOf(both, a.id).firstTake).toBeDefined();
    expect(frameOf(both, b.id)).toMatchObject({
      file: "returned.png",
      check: "unexpected text OPEN",
    });
    expect(frameOf(both, b.id).firstTake).toBeUndefined();
  });

  it("counts a redo being prepared for sending once, so room for two redos makes two", () => {
    const making = videoMaking();
    const [a, b] = making.frames.filter((f) => f.kind !== "product");
    if (!a || !b) throw new Error("two pictures needed");
    const job = { ...making, ceilingUsd: frameUsd(making, a) + frameUsd(making, b) };
    const preparing = [
      { action: { kind: "frame" as const, frame: a.id }, priceUsd: frameUsd(job, a) },
    ];
    const both = looked(looked(job, lettering, true, { frameId: a.id }), lettering, true, {
      frameId: b.id,
      requestId: "rb",
      underway: preparing,
    });
    expect(frameOf(both, a.id).firstTake).toBeDefined();
    expect(frameOf(both, b.id).firstTake).toMatchObject({ requestId: "rb" });
  });

  it("records a redo whose fate is unknown as a possible charge before going back to the first picture", () => {
    const queued = looked(videoMaking(), lettering, true);
    const id = wideId(queued);
    const sent = {
      ...queued,
      frames: queued.frames.map((f) => (f.id === id ? { ...f, requestId: "r2" } : f)),
    };
    const job = localWorkFailed(
      withRedoMaybeBilled(sent, { frame: id }, "r2", NOW),
      { frame: id },
      "r2",
      "Forbidden",
    );
    expect(job.charges).toContainEqual(
      expect.objectContaining({
        requestId: "r2",
        usd: frameUsd(sent, frameOf(sent, id)),
        billed: false,
      }),
    );
    expect(frameOf(job, id)).toMatchObject({ file: "returned.png", requestId: "r1" });
  });
});
