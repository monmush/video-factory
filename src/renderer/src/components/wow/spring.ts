export type Spring = { x: number; y: number; vx: number; vy: number };

export type SpringRules = { stiffness: number; damping: number };

export const LONGEST_STEP_S = 1 / 30;

export const springAt = (point: { x: number; y: number }): Spring => ({
  x: point.x,
  y: point.y,
  vx: 0,
  vy: 0,
});

export function stepSpring(
  state: Spring,
  goal: { x: number; y: number },
  dtSeconds: number,
  rules: SpringRules,
): Spring {
  const dt = Math.min(Math.max(dtSeconds, 0), LONGEST_STEP_S);
  const ax = rules.stiffness * (goal.x - state.x) - rules.damping * state.vx;
  const ay = rules.stiffness * (goal.y - state.y) - rules.damping * state.vy;
  const vx = state.vx + ax * dt;
  const vy = state.vy + ay * dt;
  return { x: state.x + vx * dt, y: state.y + vy * dt, vx, vy };
}
