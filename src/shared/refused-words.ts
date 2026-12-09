import type { JobSegment } from "./speech";
import { swapsVoice, videoModel } from "./video-models";

export type RefusedStep = "segment" | "swap";

export interface RefusedWords {
  step: RefusedStep;
  model: string;
  text: string;
}

const norm = (text: string) => text.replace(/\s+/g, " ").trim();

export const refusalOf = (step: RefusedStep, model: string, text: string): RefusedWords => ({
  step,
  model,
  text: norm(text),
});

export const refusesSending = (
  refused: RefusedWords | undefined,
  step: RefusedStep,
  model: string,
  text: string,
) =>
  Boolean(
    refused && refused.step === step && refused.model === model && refused.text === norm(text),
  );

export const lineBlocked = (seg: Pick<JobSegment, "state" | "refused" | "text">) =>
  seg.state === "failed" && Boolean(seg.refused && seg.refused.text === norm(seg.text));

export function modelUnblocks(seg: Pick<JobSegment, "refused">, model: string | undefined) {
  const refused = seg.refused;
  if (!refused || model === undefined) return false;
  if (refused.step === "swap") return !swapsVoice(videoModel(model));
  return model !== refused.model;
}

export interface RefusedLine {
  line: number;
  words: string;
}

export function refusedLines(job: {
  segments?: JobSegment[];
  lines: readonly { text: string }[];
}): RefusedLine[] {
  const lines = [...new Set((job.segments ?? []).filter(lineBlocked).map((s) => s.line))];
  return lines.sort((a, b) => a - b).map((line) => ({ line, words: job.lines[line]?.text ?? "" }));
}

export const lineRefused = (job: Parameters<typeof refusedLines>[0], line: number) =>
  refusedLines(job).some((r) => r.line === line);

const SHORT_WORDS_CHARS = 40;

export function shortWords(text: string, most = SHORT_WORDS_CHARS): string {
  const words = norm(text);
  if (words.length <= most) return words;
  const cut = words.slice(0, most + 1);
  const atSpace = cut.lastIndexOf(" ");
  const kept = atSpace > 0 ? cut.slice(0, atSpace) : words.slice(0, most);
  return `${kept.replace(/[\s,.;:!?…-]+$/u, "")}…`;
}

export const refusedLineText = ({ line, words }: RefusedLine) =>
  `Câu ${line + 1} bị từ chối: "${shortWords(words)}"`;

export const CHANGE_WORDS_FIRST = "Hãy đổi lời trước khi thử lại.";

export const refusedLineRefusal = (refused: RefusedLine) =>
  `${refusedLineText(refused)}. ${CHANGE_WORDS_FIRST}`;
