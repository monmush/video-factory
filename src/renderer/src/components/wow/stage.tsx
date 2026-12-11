import { Check } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useWowMode } from "@/lib/wow-mode";
import {
  lightNames,
  MOST_AGENTS,
  partName,
  type StageAgent,
  type StageEffect,
  type StageParts,
  startStage,
} from "./engine";
import { ROLE_NAMES } from "./roles";

const EFFECT_MS: Record<StageEffect["kind"], number> = { done: 700, fade: 300 };
const DONE_SHOWN_MS = 1600;
const ISLAND_OUT_MS = 260;
const DOT_PX = 8;
const DOT_OVERLAP_PX = 3;
const ISLAND_PADDING_PX = 22;

type IslandState = "hidden" | "busy" | "done" | "leaving";

const paint = (seat: number) =>
  ({ "--c": `var(--agent-${(seat % MOST_AGENTS) + 1})`, "--seat": seat }) as CSSProperties;

export function WowStage() {
  return useWowMode() ? <Stage /> : null;
}

function useStage(parts: StageParts) {
  const [agents, setAgents] = useState<StageAgent[]>([]);
  const [effects, setEffects] = useState<StageEffect[]>([]);
  useEffect(() => {
    const timers = new Set<number>();
    const stop = startStage(
      {
        agents: setAgents,
        effect: (effect) => {
          setEffects((list) => [...list, effect]);
          const timer = window.setTimeout(() => {
            timers.delete(timer);
            setEffects((list) => list.filter((e) => e.id !== effect.id));
          }, EFFECT_MS[effect.kind]);
          timers.add(timer);
        },
      },
      parts,
    );
    return () => {
      stop();
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [parts]);
  return { agents, effects };
}

function useIsland(busy: number): IslandState {
  const [state, setState] = useState<IslandState>("hidden");
  useEffect(() => {
    setState((now) => (busy > 0 ? "busy" : now === "busy" ? "done" : now));
  }, [busy]);
  useEffect(() => {
    if (state !== "done" && state !== "leaving") return;
    const timer = window.setTimeout(
      () => setState(state === "done" ? "leaving" : "hidden"),
      state === "done" ? DONE_SHOWN_MS : ISLAND_OUT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [state]);
  return state;
}

function Stage() {
  const parts = useRef<StageParts>(new Map()).current;
  const bind = (name: string) => (element: HTMLElement | null) => {
    if (element) parts.set(name, element);
    else parts.delete(name);
  };
  const { agents, effects } = useStage(parts);
  const flying = agents.filter((agent) => agent.phase !== "waiting");
  const busy = flying.filter((agent) => agent.phase !== "leaving").length;
  const island = useIsland(busy);

  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[1000] overflow-hidden">
      {island !== "hidden" && <WindowFrame busy={busy} />}
      {flying.map((agent) =>
        agent.phase === "working"
          ? lightNames(agent).map((name) => (
              <div
                key={`${name}:${agent.target}`}
                ref={bind(name)}
                className="wow-light"
                style={paint(agent.seat)}
              >
                <div className="wow-light-body wow-light-enter">
                  <LightParts />
                </div>
              </div>
            ))
          : null,
      )}
      {effects.map((effect) => (
        <Effect key={effect.id} effect={effect} />
      ))}
      {flying.map((agent) => (
        <span
          key={agent.seat}
          ref={bind(partName.badge(agent.seat))}
          className="wow-badge"
          style={paint(agent.seat)}
        >
          <span className="wow-tag">
            <span className="wow-role">{ROLE_NAMES[agent.role]}</span>
            {agent.phase === "leaving" ? (
              <span key="done" className="wow-doing flex items-center gap-0.5">
                Xong
                <Check className="size-3" strokeWidth={3} />
              </span>
            ) : (
              <>
                {agent.doing && (
                  <span key={agent.doing} className="wow-doing">
                    {agent.doing}
                  </span>
                )}
                <span className="wow-typing">
                  <i />
                  <i />
                  <i />
                </span>
              </>
            )}
          </span>
        </span>
      ))}
      <Island state={island} agents={flying} busy={busy} bind={bind(partName.island)} />
    </div>,
    document.body,
  );
}

function LightParts({ done }: { done?: boolean }) {
  return (
    <>
      <div className={done ? "wow-light-flash" : "wow-light-sheen"} />
      <div className="wow-light-rim" />
      <div className="wow-light-ring">
        <div className="wow-light-beam" />
      </div>
    </>
  );
}

function Effect({ effect }: { effect: StageEffect }) {
  const { box } = effect;
  return (
    <div
      className="wow-light"
      style={
        {
          ...paint(effect.seat),
          "--r": `${box.radius}px`,
          visibility: "visible",
          transform: `translate3d(${box.x}px, ${box.y}px, 0)`,
          width: box.width,
          height: box.height,
          clipPath: box.clip,
        } as CSSProperties
      }
    >
      <div
        className={cn(
          "wow-light-body",
          effect.kind === "done" ? "wow-light-done" : "wow-light-out",
        )}
      >
        <LightParts done={effect.kind === "done"} />
      </div>
    </div>
  );
}

function Island({
  state,
  agents,
  busy,
  bind,
}: {
  state: IslandState;
  agents: StageAgent[];
  busy: number;
  bind: (element: HTMLElement | null) => void;
}) {
  const content = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.offsetWidth + ISLAND_PADDING_PX));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const finished = state === "done" || state === "leaving";
  const dots = finished ? [] : agents;
  return (
    <div
      ref={bind}
      className={cn(
        "wow-island",
        state === "hidden" && "wow-island-hidden",
        (state === "busy" || state === "done") && "wow-island-shown",
        state === "leaving" && "wow-island-leaving",
      )}
      style={{ width: width ?? undefined }}
    >
      <span ref={content} className="wow-island-content">
        {dots.length > 0 && (
          <span
            className="wow-island-dots"
            style={{ width: dots.length * DOT_PX - (dots.length - 1) * DOT_OVERLAP_PX }}
          >
            {dots.map((agent) => (
              <span
                key={agent.seat}
                className={cn("wow-island-dot", agent.phase === "leaving" && "wow-island-dot-out")}
                style={paint(agent.seat)}
              />
            ))}
          </span>
        )}
        {finished ? (
          <>
            <Check className="size-3.5" strokeWidth={2.5} />
            Xong
          </>
        ) : (
          <span>
            <span className="tabular-nums">{busy}</span> agent đang làm việc
          </span>
        )}
      </span>
    </div>
  );
}

function WindowFrame({ busy }: { busy: number }) {
  const opacity = busy > 0 ? 0.45 + 0.055 * Math.min(busy, MOST_AGENTS) : 0;
  return (
    <div
      className="wow-frame"
      style={{ opacity, transition: `opacity ${busy > 0 ? 600 : 900}ms ease-out` }}
    >
      <div className="wow-frame-ring">
        <div className="wow-frame-spin" />
      </div>
      <div className="wow-frame-glow">
        <div className="wow-frame-spin" />
      </div>
    </div>
  );
}
