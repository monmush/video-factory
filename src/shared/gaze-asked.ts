import type { Gaze } from "./shot-plan";

export type GazeAsked = "camera" | "side" | "unstated";

const ASKS_FOR_THE_CAMERA =
  /into the (lens|camera)|facing the camera|at the camera|to (the )?camera|straight (into|at|to)|into camera/i;

const NAMES_A_SIDE = /toward frame (left|right)|frame-(left|right)/i;

export function gazeAsked(requestText: string | undefined): GazeAsked {
  const text = requestText ?? "";
  const side = NAMES_A_SIDE.test(text);
  if (ASKS_FOR_THE_CAMERA.test(text) && !side) return "camera";
  return side ? "side" : "unstated";
}

export interface GazeToCheck {
  seen: Gaze | undefined;
  seatLooks: Gaze | undefined;
  seats: number;
  requestText: string | undefined;
}

export function gazeProblem({ seen, seatLooks, seats, requestText }: GazeToCheck): string | null {
  const expected = seats < 2 ? "camera" : seatLooks;
  if (!expected || expected === "camera" || !seen || seen === expected) return null;
  if (gazeAsked(requestText) === "camera") return null;
  return `looks ${seen}, should look ${expected}`;
}
