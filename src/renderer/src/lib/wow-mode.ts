import { useSyncExternalStore } from "react";

const STORAGE_KEY = "hyan:wow-mode";
const AGENT_WORK_ATTRIBUTE = "data-agent-work";
const AGENT_DOING_ATTRIBUTE = "data-agent-doing";
const AGENT_ROLE_ATTRIBUTE = "data-agent-role";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

let enabled = read();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setWowMode(next: boolean) {
  enabled = next;
  try {
    localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
  } catch {}
  for (const listener of listeners) listener();
}

export const useWowMode = () => useSyncExternalStore(subscribe, () => enabled);

export type AgentRole = "writer" | "director" | "artist" | "camera" | "assistant";

const AGENT_ROLES: readonly AgentRole[] = ["writer", "director", "artist", "camera", "assistant"];

export type RunningWork = {
  doing: string;
  role: AgentRole;
  elements: Element[];
  rects: DOMRect[];
};

type AgentWorkAttributes = {
  "data-agent-work"?: string;
  "data-agent-doing"?: string;
  "data-agent-role"?: AgentRole;
};

export const agentWork = (
  key: string,
  doing: string | false | null | undefined,
  role?: AgentRole,
): AgentWorkAttributes =>
  doing
    ? {
        [AGENT_WORK_ATTRIBUTE]: key,
        [AGENT_DOING_ATTRIBUTE]: doing,
        ...(role ? { [AGENT_ROLE_ATTRIBUTE]: role } : {}),
      }
    : {};

const roleOf = (element: Element): AgentRole => {
  const role = element.getAttribute(AGENT_ROLE_ATTRIBUTE);
  return AGENT_ROLES.find((known) => known === role) ?? "assistant";
};

const onScreen = (rect: DOMRect) =>
  rect.width > 0 &&
  rect.height > 0 &&
  rect.bottom > 0 &&
  rect.right > 0 &&
  rect.top < window.innerHeight &&
  rect.left < window.innerWidth;

export function runningWork(): Map<string, RunningWork> {
  const groups = new Map<string, RunningWork>();
  for (const element of document.querySelectorAll(`[${AGENT_WORK_ATTRIBUTE}]`)) {
    const key = element.getAttribute(AGENT_WORK_ATTRIBUTE);
    const rect = element.getBoundingClientRect();
    if (!key || !onScreen(rect)) continue;
    const group = groups.get(key);
    if (group) {
      group.elements.push(element);
      group.rects.push(rect);
    } else {
      groups.set(key, {
        doing: element.getAttribute(AGENT_DOING_ATTRIBUTE) ?? "",
        role: roleOf(element),
        elements: [element],
        rects: [rect],
      });
    }
  }
  return groups;
}

export const workIsOnPage = (key: string) =>
  document.querySelector(`[${AGENT_WORK_ATTRIBUTE}="${CSS.escape(key)}"]`) !== null;
