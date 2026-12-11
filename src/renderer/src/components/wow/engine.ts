import { type CrewMember, staffCrew } from "@shared/agent-crew";
import { type AgentRole, type RunningWork, runningWork, workIsOnPage } from "@/lib/wow-mode";
import {
  type Anchor,
  type Area,
  areaOf,
  between,
  distance,
  intersect,
  type LightBox,
  lightBox,
  type Point,
  pickAnchor,
  resolveAnchor,
  viewport,
  within,
} from "./geometry";
import { motionReduced } from "./reduced-motion";
import { nextSpawnAt } from "./spawn";
import { LONGEST_STEP_S, type Spring, springAt, stepSpring } from "./spring";

export const MOST_AGENTS = 10;
const RULES = { seats: MOST_AGENTS, dwellMs: 5000 };
const TICK_MS = 250;
const SHORTEST_PAUSE_MS = 1400;
const LONGEST_PAUSE_MS = 2800;
const TRAVEL = { stiffness: 120, damping: 20 };
const TRAIL = { stiffness: 70, damping: 17 };
const ARRIVED_PX = 12;
const SHRINK_PX = 40;
const LANDED_PX = 4;
const GROW_S = 0.28;
const MOST_TILT_DEG = 12;
const TILT_PER_SPEED = 0.03;
const STILL_SPEED = 25;
const BOB_PERIOD_S = 3.2;
const ISLAND_FALLBACK_Y = 20;

export type AgentPhase = "waiting" | "flying" | "working" | "leaving";

export type StageAgent = {
  seat: number;
  target: string;
  role: AgentRole;
  doing: string;
  phase: AgentPhase;
  lights: number;
};

export type StageEffect =
  | { id: number; seat: number; kind: "ripple" | "check"; at: Point }
  | { id: number; seat: number; kind: "done" | "fade"; box: LightBox };

export interface StageView {
  agents: (agents: StageAgent[]) => void;
  effect: (effect: StageEffect) => void;
}

export type StageParts = Map<string, HTMLElement>;

export const partName = {
  island: "island",
  cursor: (seat: number) => `cursor:${seat}`,
  lean: (seat: number) => `lean:${seat}`,
  tail: (seat: number) => `tail:${seat}`,
  light: (seat: number, index: number) => `light:${seat}:${index}`,
};

export const lightNames = (agent: StageAgent) =>
  Array.from({ length: agent.lights }, (_, index) => partName.light(agent.seat, index));

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

type Spot = { element: Element; rect: DOMRect };

type Agent = StageAgent & {
  spawnAt: number;
  body: Spring;
  tail: Spring;
  scale: number;
  tilt: number;
  stillness: number;
  anchor: Anchor | null;
  driftAt: number;
  spots: Spot[];
  boxes: (LightBox | null)[];
};

const scrollers = new WeakMap<Element, Element | null>();

function scrollerOf(element: Element): Element | null {
  const known = scrollers.get(element);
  if (known !== undefined) return known;
  let parent = element.parentElement;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) {
    parent = parent.parentElement;
  }
  scrollers.set(element, parent);
  return parent;
}

function boundsOf(element: Element): Area | null {
  const screen = viewport();
  const scroller = element.isConnected ? scrollerOf(element) : null;
  return scroller ? intersect(areaOf(scroller.getBoundingClientRect()), screen) : screen;
}

const spotsOf = (work: RunningWork): Spot[] =>
  work.elements.map((element, i) => ({
    element,
    rect: work.rects[i] ?? element.getBoundingClientRect(),
  }));

function liveSpots(agent: Agent): Spot[] {
  const live = agent.spots
    .filter((spot) => spot.element.isConnected)
    .map((spot) => ({ element: spot.element, rect: spot.element.getBoundingClientRect() }));
  if (live.length > 0) agent.spots = live;
  return agent.spots;
}

const visibleArea = (spot: Spot) => {
  const bounds = boundsOf(spot.element);
  return bounds ? intersect(areaOf(spot.rect), bounds) : null;
};

const pointOf = (spring: Spring): Point => ({ x: spring.x, y: spring.y });

const sameAgents = (a: readonly StageAgent[], b: readonly StageAgent[]) =>
  a.length === b.length &&
  a.every((agent, i) => {
    const other = b[i];
    return (
      other !== undefined &&
      agent.seat === other.seat &&
      agent.target === other.target &&
      agent.role === other.role &&
      agent.doing === other.doing &&
      agent.phase === other.phase &&
      agent.lights === other.lights
    );
  });

export function startStage(view: StageView, parts: StageParts): () => void {
  const agents = new Map<number, Agent>();
  let crew: CrewMember[] = [];
  let shown: StageAgent[] = [];
  let lastSpawnAt = Number.NEGATIVE_INFINITY;
  let nextEffectId = 0;
  let frameId = 0;
  let lastFrameAt = 0;

  const emit = (effect: WithoutId<StageEffect>) => {
    nextEffectId += 1;
    view.effect({ ...effect, id: nextEffectId });
  };

  const publish = () => {
    const next = [...agents.values()]
      .sort((a, b) => a.seat - b.seat)
      .map(({ seat, target, role, doing, phase, lights }) => ({
        seat,
        target,
        role,
        doing,
        phase,
        lights,
      }));
    if (sameAgents(shown, next)) return;
    shown = next;
    view.agents(next);
  };

  const home = (): Point => {
    const island = parts.get(partName.island);
    if (!island) return { x: window.innerWidth / 2, y: ISLAND_FALLBACK_Y };
    const rect = island.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };

  const settle = (agent: Agent) => {
    if (agent.phase !== "working") return;
    const finished = !workIsOnPage(agent.target);
    for (const box of agent.boxes) {
      if (box) emit({ seat: agent.seat, kind: finished ? "done" : "fade", box });
    }
    if (finished) emit({ seat: agent.seat, kind: "check", at: pointOf(agent.body) });
  };

  const assign = (agent: Agent, member: CrewMember, work: RunningWork) => {
    if (agent.target !== member.target || agent.phase === "leaving") {
      settle(agent);
      agent.target = member.target;
      agent.anchor = null;
      agent.boxes = [];
      if (agent.phase !== "waiting") agent.phase = "flying";
    }
    agent.role = work.role;
    agent.doing = work.doing;
    agent.lights = work.rects.length;
    agent.spots = spotsOf(work);
  };

  const seat = (member: CrewMember, work: RunningWork, now: number): Agent => {
    lastSpawnAt = nextSpawnAt(lastSpawnAt, now);
    const start = springAt(home());
    return {
      seat: member.seat,
      target: member.target,
      role: work.role,
      doing: work.doing,
      phase: "waiting",
      lights: work.rects.length,
      spawnAt: lastSpawnAt,
      body: start,
      tail: start,
      scale: 0,
      tilt: 0,
      stillness: 0,
      anchor: null,
      driftAt: 0,
      spots: spotsOf(work),
      boxes: [],
    };
  };

  const release = (agent: Agent) => {
    if (agent.phase === "waiting") {
      agents.delete(agent.seat);
      return;
    }
    settle(agent);
    agent.phase = "leaving";
    agent.boxes = [];
  };

  const writeCursor = (agent: Agent, now: number, dt: number) => {
    const speed = Math.hypot(agent.body.vx, agent.body.vy);
    const ease = Math.min(1, dt * 12);
    const tiltGoal = within(agent.body.vx * TILT_PER_SPEED, -MOST_TILT_DEG, MOST_TILT_DEG);
    agent.tilt += (tiltGoal - agent.tilt) * ease;
    agent.stillness += ((speed < STILL_SPEED ? 1 : 0) - agent.stillness) * Math.min(1, dt * 4);
    const beat = ((now / 1000 + agent.seat * 0.37) * 2 * Math.PI) / BOB_PERIOD_S;
    const bobY = Math.sin(beat) * 1.5 * agent.stillness;
    const bobTilt = Math.sin(beat + 1) * 2 * agent.stillness;
    const cursor = parts.get(partName.cursor(agent.seat));
    const lean = parts.get(partName.lean(agent.seat));
    const tail = parts.get(partName.tail(agent.seat));
    if (cursor) {
      cursor.style.transform = `translate3d(${agent.body.x}px, ${agent.body.y + bobY}px, 0) scale(${agent.scale})`;
      cursor.style.visibility = "visible";
    }
    if (lean) lean.style.transform = `rotate(${agent.tilt + bobTilt}deg)`;
    if (tail) {
      tail.style.transform = `translate3d(${agent.tail.x}px, ${agent.tail.y}px, 0) scale(${agent.scale})`;
      tail.style.visibility = "visible";
    }
  };

  const writeLights = (agent: Agent) => {
    agent.boxes.forEach((box, index) => {
      const light = parts.get(partName.light(agent.seat, index));
      if (!light) return;
      if (!box) {
        light.style.visibility = "hidden";
        return;
      }
      light.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
      light.style.width = `${box.width}px`;
      light.style.height = `${box.height}px`;
      light.style.clipPath = box.clip;
      light.style.setProperty("--r", `${box.radius}px`);
      light.style.visibility = "visible";
    });
  };

  const move = (agent: Agent, goal: Point, dt: number, reduced: boolean) => {
    if (reduced) {
      agent.body = springAt(goal);
      agent.tail = springAt(goal);
      return;
    }
    agent.body = stepSpring(agent.body, goal, dt, TRAVEL);
    agent.tail = stepSpring(agent.tail, pointOf(agent.body), dt, TRAIL);
  };

  const stepAtWork = (agent: Agent, now: number, dt: number, reduced: boolean): boolean => {
    const spots = liveSpots(agent);
    const rects = spots.map((spot) => spot.rect);
    const areas = spots.map(visibleArea);
    if (!agent.anchor || (agent.phase === "working" && now >= agent.driftAt)) {
      agent.anchor = pickAnchor(rects, areas, agent.anchor ? pointOf(agent.body) : null);
      agent.driftAt = now + between(SHORTEST_PAUSE_MS, LONGEST_PAUSE_MS);
    }
    const goal = resolveAnchor(agent.anchor, rects, areas) ?? pointOf(agent.body);
    move(agent, goal, dt, reduced);
    agent.scale = reduced ? 1 : Math.min(1, agent.scale + dt / GROW_S);
    agent.boxes = spots.map((spot) => {
      const bounds = boundsOf(spot.element);
      return bounds ? lightBox(spot.rect, bounds) : null;
    });
    if (agent.phase === "working") writeLights(agent);
    if (agent.phase !== "flying" || distance(pointOf(agent.body), goal) >= ARRIVED_PX) return false;
    agent.phase = "working";
    emit({ seat: agent.seat, kind: "ripple", at: pointOf(agent.body) });
    return true;
  };

  const stepHome = (agent: Agent, dt: number, reduced: boolean): boolean => {
    const goal = home();
    move(agent, goal, dt, reduced);
    const left = distance(pointOf(agent.body), goal);
    agent.scale = Math.min(agent.scale, within(left / SHRINK_PX, 0, 1));
    if (!reduced && left > LANDED_PX) return false;
    agents.delete(agent.seat);
    return true;
  };

  const frame = (now: number) => {
    frameId = 0;
    const dt = Math.min((now - lastFrameAt) / 1000, LONGEST_STEP_S);
    lastFrameAt = now;
    const reduced = motionReduced();
    let changed = false;
    for (const agent of [...agents.values()]) {
      if (agent.phase === "waiting") {
        if (now < agent.spawnAt) continue;
        agent.phase = "flying";
        agent.body = springAt(home());
        agent.tail = agent.body;
        changed = true;
      }
      const landed =
        agent.phase === "leaving"
          ? stepHome(agent, dt, reduced)
          : stepAtWork(agent, now, dt, reduced);
      changed ||= landed;
      if (agents.has(agent.seat)) writeCursor(agent, now, dt);
    }
    if (changed) publish();
    loop();
  };

  const loop = () => {
    if (frameId || agents.size === 0) return;
    frameId = requestAnimationFrame(frame);
  };

  const tick = () => {
    const now = performance.now();
    const work = runningWork();
    crew = staffCrew(crew, [...work.keys()], now, RULES);
    const seated = new Set<number>();
    for (const member of crew) {
      const running = work.get(member.target);
      if (!running) continue;
      seated.add(member.seat);
      const agent = agents.get(member.seat);
      if (agent) assign(agent, member, running);
      else agents.set(member.seat, seat(member, running, now));
    }
    for (const agent of [...agents.values()]) {
      if (!seated.has(agent.seat) && agent.phase !== "leaving") release(agent);
    }
    publish();
    loop();
  };

  tick();
  const timer = window.setInterval(tick, TICK_MS);
  return () => {
    window.clearInterval(timer);
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
  };
}
