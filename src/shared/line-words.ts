import type { ScriptLine } from "./ipc";
import { coverageErrors } from "./shot-plan";
import type { VideoJob } from "./video-job";

export const cleanWords = (text: string) => text.replace(/\s+/g, " ").trim();

const wordsOf = (text: string) => cleanWords(text).split(" ").filter(Boolean);

const ENDS_A_PHRASE = /[,.!?…;:]["”']?$/;

function sameStart(a: readonly string[], b: readonly string[]): number {
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at++;
  return at;
}

function sameEnd(a: readonly string[], b: readonly string[], limit: number): number {
  let n = 0;
  while (n < limit && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function splitAtPhrases(words: readonly string[], weights: readonly number[]): string[] | null {
  if (weights.length === 1) return [words.join(" ")];
  const total = weights.reduce((a, b) => a + b, 0);
  const marks = words.flatMap((w, i) =>
    ENDS_A_PHRASE.test(w) && i < words.length - 1 ? [i + 1] : [],
  );
  const cuts: number[] = [];
  let acc = 0;
  for (let k = 0; k < weights.length - 1; k++) {
    acc += weights[k] as number;
    const want = (acc / total) * words.length;
    const after = cuts.at(-1) ?? 0;
    const cutsLeft = weights.length - 2 - k;
    const options = marks.filter((m) => m > after && marks.filter((x) => x > m).length >= cutsLeft);
    const nearest = options.sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0];
    if (nearest === undefined) return null;
    cuts.push(nearest);
  }
  return [0, ...cuts].map((from, k) => words.slice(from, cuts[k] ?? words.length).join(" "));
}

const rangesOf = (counts: readonly number[]) => {
  let at = 0;
  return counts.map((n) => {
    const range = [at, at + n] as const;
    at += n;
    return range;
  });
};

function nearestSplit(oldParts: readonly string[], text: string): string[] | null {
  const counts = oldParts.map((p) => wordsOf(p).length);
  const old = oldParts.flatMap(wordsOf);
  const next = wordsOf(text);
  const prefix = sameStart(old, next);
  const suffix = sameEnd(old, next, Math.min(old.length, next.length) - prefix);
  const changedEnd = old.length - suffix;
  const ranges = rangesOf(counts);
  let touched = ranges.flatMap(([a, b], i) => (a < changedEnd && b > prefix ? [i] : []));
  if (!touched.length) {
    if (old.length === next.length) return oldParts.map(cleanWords);
    touched = [ranges.findIndex(([, b]) => prefix <= b)];
  }
  const first = touched[0] as number;
  const last = touched.at(-1) as number;
  const from = (ranges[first] as readonly [number, number])[0];
  const to = next.length - (old.length - (ranges[last] as readonly [number, number])[1]);
  const pieces = splitAtPhrases(next.slice(from, to), counts.slice(first, last + 1));
  if (!pieces) return null;
  return oldParts.map((part, i) =>
    i < first || i > last ? cleanWords(part) : (pieces[i - first] as string),
  );
}

const coversTheLine = (parts: readonly string[], text: string) =>
  coverageErrors(
    parts.map((t) => ({ line: 0, text: t })),
    [{ characterId: "speaker", speaker: "", text }],
  ).length === 0;

export function splitLineWords(oldParts: readonly string[], newText: string): string[] | null {
  const text = cleanWords(newText);
  if (!text || !oldParts.length) return null;
  if (oldParts.length === 1) return [text];
  const nearest = nearestSplit(oldParts, text);
  if (nearest && coversTheLine(nearest, text)) return nearest;
  const whole = splitAtPhrases(
    wordsOf(text),
    oldParts.map((p) => wordsOf(p).length),
  );
  return whole && coversTheLine(whole, text) ? whole : null;
}

export interface WordDraft {
  line: number;
  text: string;
  against: string;
}

type DraftsOf = Pick<VideoJob, "lines" | "wordDrafts">;

export const waitingDrafts = (job: DraftsOf): WordDraft[] =>
  (job.wordDrafts ?? []).filter((d) => {
    const line = job.lines[d.line];
    return Boolean(line) && cleanWords(line?.text ?? "") === d.against && d.text !== d.against;
  });

export const draftOf = (job: DraftsOf, line: number) =>
  waitingDrafts(job).find((d) => d.line === line);

function withDrafts<J extends DraftsOf>(job: J, drafts: WordDraft[]): J {
  const { wordDrafts: _, ...rest } = job;
  return (drafts.length ? { ...rest, wordDrafts: drafts } : rest) as J;
}

export const withoutStaleDrafts = <J extends DraftsOf>(job: J): J => {
  const waiting = waitingDrafts(job);
  return waiting.length === (job.wordDrafts?.length ?? 0) ? job : withDrafts(job, waiting);
};

export function withWordDraft<J extends DraftsOf>(job: J, line: number, text: string): J {
  const current = job.lines[line];
  if (!current) throw new Error(`Không có câu thoại ${line + 1}`);
  const words = cleanWords(text);
  const against = cleanWords(current.text);
  const others = waitingDrafts(job).filter((d) => d.line !== line);
  const drafts = !words || words === against ? others : [...others, { line, text: words, against }];
  return withDrafts(
    job,
    drafts.sort((a, b) => a.line - b.line),
  );
}

const spokenAt = (lines: readonly ScriptLine[]) =>
  lines.flatMap((l, i) => (l.characterId && l.text.trim() ? [i] : []));

export function videoLineOf(scriptLines: readonly ScriptLine[], index: number): number | null {
  const at = spokenAt(scriptLines).indexOf(index);
  return at < 0 ? null : at;
}

export const scriptLineOf = (scriptLines: readonly ScriptLine[], videoLine: number) =>
  spokenAt(scriptLines)[videoLine] ?? null;

export function scriptLinesFollowing(
  scriptLines: readonly ScriptLine[],
  videoLines: readonly ScriptLine[],
): ScriptLine[] | null {
  const spoken = spokenAt(scriptLines);
  if (spoken.length !== videoLines.length) return null;
  const pairs = spoken.map((at, k) => ({
    at,
    script: scriptLines[at] as ScriptLine,
    video: videoLines[k] as ScriptLine,
  }));
  if (pairs.some((p) => p.script.characterId !== p.video.characterId)) return null;
  const differ = pairs.filter((p) => cleanWords(p.script.text) !== cleanWords(p.video.text));
  if (!differ.length) return null;
  const next = scriptLines.map((l) => ({ ...l }));
  for (const p of differ) next[p.at] = { ...p.script, text: p.video.text };
  return next;
}

export function scenesText(indices: readonly number[]): string {
  const n = [...new Set(indices)].sort((a, b) => a - b).map((i) => i + 1);
  const first = n[0];
  const last = n.at(-1);
  if (first === undefined || last === undefined) return "";
  if (n.length > 1 && last - first === n.length - 1) return `cảnh ${first}–${last}`;
  return `cảnh ${n.join(", ")}`;
}
