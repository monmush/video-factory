import { withoutCues } from "./cues";
import type { Board, ChatMessage, Script, ScriptLine } from "./ipc";

type StoredBoard = Partial<Record<keyof Board, unknown>>;

const isRecord = (value: unknown): value is StoredBoard =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function boardFromFile(stored: unknown): Board {
  const fields = isRecord(stored) ? stored : {};
  const scripts = Array.isArray(fields.scripts) ? (fields.scripts as Script[]) : [];
  numberScripts(scripts);
  return {
    ...(fields as Partial<Board>),
    version: 1,
    scripts,
    messages: Array.isArray(fields.messages) ? (fields.messages as ChatMessage[]) : [],
  };
}

export const scriptNumber = (script: Pick<Script, "number">): number => script.number ?? 0;

export const numberIn = (scripts: readonly Script[], id: string): number => {
  const script = scripts.find((s) => s.id === id);
  return script ? scriptNumber(script) : 0;
};

export function numberScripts(scripts: Script[]): void {
  const unnumbered = scripts.filter((s) => !s.number);
  if (!unnumbered.length) return;
  let last = Math.max(0, ...scripts.map(scriptNumber));
  for (const script of [...boardOrder(unnumbered), ...unnumbered.filter((s) => s.deletedAt)]) {
    last += 1;
    script.number = last;
  }
}

export const scriptByNumber = (scripts: readonly Script[], n: number): Script | undefined =>
  scripts.find((s) => s.number === n);

export function nearestNumbers(scripts: readonly Script[], n: number, count = 3): Script[] {
  const distance = (s: Script) => Math.abs(scriptNumber(s) - n);
  return [...scripts]
    .sort((a, b) => distance(a) - distance(b) || scriptNumber(a) - scriptNumber(b))
    .slice(0, count)
    .sort((a, b) => scriptNumber(a) - scriptNumber(b));
}

export function settleCutOffReply(message: ChatMessage) {
  message.pending = false;
  if (!message.parts) {
    message.text ||= "Đã dừng giữa chừng.";
    return;
  }
  message.outcome = "stopped";
  for (const part of message.parts) {
    if (part.type === "tool" && part.status === "running") part.status = "done";
  }
}

export function boardOrder(scripts: Script[]): Script[] {
  const live = scripts.filter((s) => !s.deletedAt);
  return [...live.filter((s) => s.pinned), ...live.filter((s) => !s.pinned)];
}

export const beingShortened = (s: Pick<Script, "changing">) => s.changing === "length";

export const inPlay = (scripts: Script[]): Script[] =>
  boardOrder(scripts).filter((s) => s.status === "ready" || beingShortened(s));

export function clearMarks(board: Board) {
  for (const s of board.scripts) {
    s.mark = null;
    delete s.changeUndo;
    delete s.notShortened;
  }
}

export const DEFAULT_TARGET_SEC = 45;
export const MIN_TARGET_SEC = 10;
export const MAX_TARGET_SEC = 210;
export const MAX_SCRIPT_LINES = 80;

export function clampTarget(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(MAX_TARGET_SEC, Math.max(MIN_TARGET_SEC, Math.round(n)));
}

export function statedLength(text: string): { seconds: number | null; phrase: string } | null {
  const found = text.match(/(\d+)\s*(giây|s\b|phút)/i);
  if (!found) return null;
  const perUnit = found[2]?.toLowerCase() === "phút" ? 60 : 1;
  return { seconds: clampTarget(Number(found[1]) * perUnit), phrase: found[0] };
}

export const MAX_HOLDS_SEC = 4;

export const syllables = (lines: readonly Pick<ScriptLine, "text">[]) =>
  lines.reduce(
    (n, line) =>
      n +
      withoutCues(line.text)
        .split(/\s+/)
        .filter((w) => /\p{L}/u.test(w)).length,
    0,
  );

export function formatSeconds(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} giây`;
  return s % 60 ? `${Math.floor(s / 60)} phút ${s % 60} giây` : `${s / 60} phút`;
}

export const formatSecondsShort = (seconds: number) => `${Math.round(seconds)}s`;

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
