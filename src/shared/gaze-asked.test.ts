import { describe, expect, it } from "vitest";
import { gazeAsked, gazeProblem } from "./gaze-asked";

const TO_THE_LENS =
  "Medium close-up of {{an}} seated at the tea table, speaking straight into the lens with a warm smile, soft window light.";
const TO_THE_LEFT =
  "Medium shot of {{an}} at the counter, eyes toward frame left as she listens, steam rising from the cup.";
const BOTH =
  "{{ba}} glances toward frame right at first, then turns to look into the camera as he finishes the sentence.";
const NEITHER = "Close-up of {{an}}'s hands pouring tea into a small cup on a wooden tray.";

describe("where a picture's request asks the person to look", () => {
  it("reads the camera, a side, or nothing from the request", () => {
    expect(gazeAsked(TO_THE_LENS)).toBe("camera");
    expect(gazeAsked("Portrait of {{an}} facing the camera, framed frame-centre.")).toBe("camera");
    expect(gazeAsked(TO_THE_LEFT)).toBe("side");
    expect(gazeAsked("{{ba}} faces frame-right, talking to his friend.")).toBe("side");
    expect(gazeAsked(BOTH)).toBe("side");
    expect(gazeAsked(NEITHER)).toBe("unstated");
    expect(gazeAsked(undefined)).toBe("unstated");
  });
});

describe("the eye-direction flag", () => {
  const seatedLeft = { seatLooks: "frame_left" as const, seats: 2 };

  it("is not raised when the request asked for the camera and the person looks at it", () => {
    expect(gazeProblem({ ...seatedLeft, seen: "camera", requestText: TO_THE_LENS })).toBeNull();
  });

  it("follows the seat when the request names a side, both, or nothing", () => {
    const flag = "looks camera, should look frame_left";
    expect(gazeProblem({ ...seatedLeft, seen: "camera", requestText: TO_THE_LEFT })).toBe(flag);
    expect(gazeProblem({ ...seatedLeft, seen: "camera", requestText: BOTH })).toBe(flag);
    expect(gazeProblem({ ...seatedLeft, seen: "camera", requestText: NEITHER })).toBe(flag);
    expect(gazeProblem({ ...seatedLeft, seen: "camera", requestText: undefined })).toBe(flag);
    expect(gazeProblem({ ...seatedLeft, seen: "frame_left", requestText: NEITHER })).toBeNull();
  });

  it("never flags a person alone in the video", () => {
    expect(
      gazeProblem({ seen: "frame_right", seatLooks: "frame_left", seats: 1, requestText: NEITHER }),
    ).toBeNull();
  });
});
