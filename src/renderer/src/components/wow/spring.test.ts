import { describe, expect, it } from "vitest";
import { type Spring, type SpringRules, springAt, stepSpring } from "./spring";

const travel: SpringRules = { stiffness: 120, damping: 20 };
const goal = { x: 300, y: -120 };

function fly(steps: number, dt: number, rules: SpringRules) {
  let state: Spring = springAt({ x: 0, y: 0 });
  let furthestX = 0;
  for (let i = 0; i < steps; i++) {
    state = stepSpring(state, goal, dt, rules);
    furthestX = Math.max(furthestX, state.x);
  }
  return { state, furthestX };
}

describe("a cursor flies to where it is sent", () => {
  it("lands on the goal without swinging far past it", () => {
    const { state, furthestX } = fly(90, 1 / 30, travel);
    expect(state.x).toBeCloseTo(goal.x, 0);
    expect(state.y).toBeCloseTo(goal.y, 0);
    expect(furthestX).toBeLessThan(goal.x * 1.05);
  });

  it("stays calm after a long pause between frames", () => {
    const { state, furthestX } = fly(90, 2, travel);
    expect(state.x).toBeCloseTo(goal.x, 0);
    expect(furthestX).toBeLessThan(goal.x * 1.05);
  });
});
