import { type CrewMember, staffCrew } from "@shared/agent-crew";
import { type AgentRole, type RunningWork, runningWork, workIsOnPage } from "@/lib/wow-mode";
import {
  type Area,
  areaOf,
  distance,
  dockOn,
  intersect,
  type LightBox,
  lightBox,
  type Point,
  viewport,
  within,
} from "./geometry";
import { motionReduced } from "./reduced-motion";
import { nextSpawnAt } from "./spawn";
import { LONGEST_STEP_S, type Spring, springAt, stepSpring } from "./spring";

export const MOST_AGENTS = 10;
const RULES = { seats: MOST_AGENTS, dwellMs: 5000 };
const TICK_MS = 250;
const TRAVEL = { stiffness: 120, damping: 20 };
const DONE_SHOWN_MS = 700;
const ARRIVED_PX = 12;
const SHRINK_PX = 40;
const LANDED_PX = 4;
const GROW_S = 0.28;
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

export type StageEffect = { id: number; seat: number; kind: "done" | "fade"; box: LightBox };

export interface StageView {
  agents: (agents: StageAgent[]) => void;
  effect: (effect: StageEffect) => void;
}

export type StageParts = Map<string, HTMLElement>;

export const partName = {
  island: "island",
  badge: (seat: number) => `badge:${seat}`,
  light: (seat: number, index: number) => `light:${seat}:${index}`,
};

export const lightNames = (agent: StageAgent) =>
  Array.from({ length: agent.lights }, (_, index) => partName.light(agent.seat, index));

type Spot = { element: Element; rect: DOMRect };

type Agent = StageAgent & {
  spawnAt: number;
  leaveAt: number;
  body: Spring;
  scale: number;
  narrow: boolean;
  room: number;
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

  const emit = (effect: Omit<StageEffect, "id">) => {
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

  const settle = (agent: Agent): boolean => {
    if (agent.phase !== "working") return false;
    const finished = !workIsOnPage(agent.target);
    for (const box of agent.boxes) {
      if (box) emit({ seat: agent.seat, kind: finished ? "done" : "fade", box });
    }
    return finished;
  };

  const assign = (agent: Agent, member: CrewMember, work: RunningWork) => {
    if (agent.target !== member.target || agent.phase === "leaving") {
      settle(agent);
      agent.target = member.target;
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
      leaveAt: 0,
      body: start,
      scale: 0,
      narrow: false,
      room: 0,
      spots: spotsOf(work),
      boxes: [],
    };
  };

  const release = (agent: Agent) => {
    if (agent.phase === "waiting") {
      agents.delete(agent.seat);
      return;
    }
    agent.leaveAt = settle(agent) ? performance.now() + DONE_SHOWN_MS : 0;
    agent.phase = "leaving";
    agent.boxes = [];
  };

  const writeBadge = (agent: Agent) => {
    const badge = parts.get(partName.badge(agent.seat));
    if (!badge) return;
    badge.style.transform = `translate3d(${agent.body.x}px, ${agent.body.y}px, 0) scale(${agent.scale})`;
    badge.style.setProperty("--room", `${agent.room}px`);
    badge.dataset.narrow = String(agent.narrow);
    badge.style.visibility = "visible";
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
    agent.body = reduced ? springAt(goal) : stepSpring(agent.body, goal, dt, TRAVEL);
  };

  const stepAtWork = (agent: Agent, dt: number, reduced: boolean): boolean => {
    const spots = liveSpots(agent);
    const dock = dockOn(
      spots.map((spot) => spot.rect),
      spots.map(visibleArea),
    );
    const goal = dock?.at ?? pointOf(agent.body);
    if (dock) {
      agent.narrow = dock.narrow;
      agent.room = dock.room;
    }
    move(agent, goal, dt, reduced);
    agent.scale = reduced ? 1 : Math.min(1, agent.scale + dt / GROW_S);
    agent.boxes = spots.map((spot) => {
      const bounds = boundsOf(spot.element);
      return bounds ? lightBox(spot.rect, bounds) : null;
    });
    if (agent.phase === "working") writeLights(agent);
    if (agent.phase !== "flying" || distance(pointOf(agent.body), goal) >= ARRIVED_PX) return false;
    agent.phase = "working";
    return true;
  };

  const stepHome = (agent: Agent, now: number, dt: number, reduced: boolean): boolean => {
    if (now < agent.leaveAt) return false;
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
        changed = true;
      }
      const landed =
        agent.phase === "leaving"
          ? stepHome(agent, now, dt, reduced)
          : stepAtWork(agent, dt, reduced);
      changed ||= landed;
      if (agents.has(agent.seat)) writeBadge(agent);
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
