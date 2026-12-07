import { NEEDS_OWN_AI } from "./agent/outside-policy";
import { isOutsideWork } from "./agent/outside-work";

export type TextAiMode = "claude-code" | "fal" | "fixture";

export interface TextAsk {
  system: string;
  prompt: string;
  purpose: string;
  sessionId?: string;
  temperature?: number;
  model?: string;
  effort?: string;
  onText?: (soFar: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface TextRoutes {
  mode: () => TextAiMode;
  own: (input: TextAsk) => Promise<string>;
  paid: (input: TextAsk) => Promise<string>;
}

export function textRoute(mode: TextAiMode, fromOutside: boolean): "own" | "paid" {
  if (mode === "fixture") throw new Error("Text AI is not available in fixture mode");
  if (mode === "claude-code") return "own";
  if (fromOutside) throw new Error(NEEDS_OWN_AI);
  return "paid";
}

export const textAsker =
  (routes: TextRoutes) =>
  async (input: TextAsk): Promise<string> =>
    textRoute(routes.mode(), isOutsideWork()) === "own" ? routes.own(input) : routes.paid(input);
