import { splitTrailingCue } from "./cues";
import { type Mishap, SPEECH_CUT_OFF, withMishaps } from "./mishaps";
import { PACE_OF_VIDEOS_MADE_BEFORE_PACES } from "./pace";
import type { RefusedWords } from "./refused-words";
import type { CancelAsked } from "./request-deadline";
import { type Alignment, estimatePartSec, type LineChars } from "./shot-plan";
import type { JobShot } from "./video-job";
import { longerSpeechSec, SPEECH_MARGIN_SEC, videoModel } from "./video-models";
import type { VoiceSwap } from "./voice-swap";

export type SegmentState = "queued" | "rendering" | "done" | "failed" | "stopped";

export type SegmentWay = "read";

export interface SpeechSegment {
  id: string;
  line: number;
  shots: number[];
  speakerShot: number | null;
  characterId: string;
  text: string;
  frame: string;
  hold: number;
  pace?: number;
  way?: SegmentWay;
}

export interface SpeechBounds {
  start: number;
  end: number;
}

export interface JobSegment extends SpeechSegment {
  state: SegmentState;
  pick?: string;
  model?: string;
  seconds?: number;
  atLeastSec?: number;
  requestId?: string;
  lastTryOf?: string;
  submittedAt?: string;
  sending?: string;
  cancelAsked?: CancelAsked;
  resultUrl?: string;
  costUsd?: number | null;
  costBilled?: boolean;
  busyAnswers?: number;
  retried: boolean;
  failures: number;
  autoRedos?: number;
  rejectedClips?: number;
  cutOffs?: number;
  rejectedModels?: string[];
  clip?: string;
  clipSec?: number;
  speech?: SpeechBounds;
  rate?: number;
  swap?: VoiceSwap;
  refused?: RefusedWords;
  mishaps?: Mishap[];
  error?: string;
}

export type GroupedShot = Pick<
  JobShot,
  "index" | "kind" | "lineIndex" | "characterId" | "text" | "hold"
>;

const norm = (text: string) => text.replace(/\s+/g, " ").trim();

const hasWordsToRead = (text: string) => splitTrailingCue(text).words.trim().length > 0;

export function speechSegments<S extends GroupedShot>(
  lines: readonly { characterId: string | null }[],
  shots: readonly S[],
  frameOf: (shot: S) => string,
  pictureOfSpeaker: (characterId: string) => string | null,
  pace: number | undefined,
  readable: (segment: { id: string; characterId: string }) => boolean = () => false,
  onlyRead = false,
): SpeechSegment[] {
  const segments: SpeechSegment[] = [];
  lines.forEach((line, lineIndex) => {
    const speaker = line.characterId;
    const own = shots.filter((s) => s.lineIndex === lineIndex);
    if (!speaker || !own.length) return;
    const starts = onlyRead ? [] : own.flatMap((s, i) => (s.kind === "speaker" ? [i] : []));
    const groups = starts.length
      ? starts.map((at, k) => own.slice(k === 0 ? 0 : at, starts[k + 1] ?? own.length))
      : [own];
    groups.forEach((group, k) => {
      const speakerShot = onlyRead ? null : (group.find((s) => s.kind === "speaker") ?? null);
      const frame = speakerShot ? frameOf(speakerShot) : pictureOfSpeaker(speaker);
      const id = `line-${lineIndex + 1}-${k + 1}`;
      const text = norm(group.map((s) => s.text).join(" "));
      const read =
        !speakerShot &&
        hasWordsToRead(text) &&
        (onlyRead || readable({ id, characterId: speaker }));
      if (onlyRead && !read) return;
      if (!frame && !read) return;
      segments.push({
        id,
        line: lineIndex,
        shots: group.map((s) => s.index),
        speakerShot: speakerShot?.index ?? null,
        characterId: speaker,
        text,
        frame: frame ?? "",
        hold: group.at(-1)?.hold ?? 0,
        ...(pace === undefined ? {} : { pace }),
        ...(read ? { way: "read" as const } : {}),
      });
    });
  });
  return segments;
}

export const newSegment = (segment: SpeechSegment): JobSegment => ({
  ...segment,
  state: "queued",
  retried: false,
  failures: 0,
});

const samePlan = (a: SpeechSegment, b: SpeechSegment) =>
  a.id === b.id &&
  a.text === b.text &&
  a.frame === b.frame &&
  a.characterId === b.characterId &&
  a.hold === b.hold &&
  a.pace === b.pace &&
  a.shots.join() === b.shots.join();

export const wayKept = (seg: JobSegment) =>
  Boolean(seg.sending) || seg.failures > 0 || segmentSentOrMade(seg);

function withWayOf(seg: JobSegment, planned: SpeechSegment): JobSegment {
  if (seg.way === planned.way) return seg;
  const { way: _, ...rest } = seg;
  return planned.way ? { ...rest, way: planned.way } : rest;
}

export function withSegments(
  made: readonly JobSegment[] | undefined,
  planned: readonly SpeechSegment[],
): JobSegment[] {
  return planned.map((p) => {
    const kept = made?.find((m) => samePlan(m, p));
    if (!kept) return newSegment(p);
    return wayKept(kept) ? kept : withWayOf(kept, p);
  });
}

export const isRead = (seg: Pick<SpeechSegment, "way">) => seg.way === "read";

export const CUE_SEC = 1;

export const segmentPace = (seg: Pick<SpeechSegment, "pace">) =>
  seg.pace ?? PACE_OF_VIDEOS_MADE_BEFORE_PACES;

export const speakingSec = (seg: Pick<SpeechSegment, "text" | "pace">) =>
  estimatePartSec(seg.text, segmentPace(seg)) + (splitTrailingCue(seg.text).cue ? CUE_SEC : 0);

export const wantedSec = (seg: Pick<JobSegment, "text" | "hold" | "atLeastSec" | "pace">) =>
  Math.max(speakingSec(seg) + seg.hold + SPEECH_MARGIN_SEC, seg.atLeastSec ?? 0);

export const segmentSentOrMade = (seg: JobSegment) =>
  Boolean(seg.requestId || seg.state === "rendering" || seg.state === "done");

const clearedRequest = (seg: JobSegment): JobSegment => ({
  ...seg,
  requestId: undefined,
  submittedAt: undefined,
  sending: undefined,
  resultUrl: undefined,
  busyAnswers: undefined,
  model: undefined,
  seconds: undefined,
});

export function segmentAttemptFailed(seg: JobSegment, message: string): JobSegment {
  const base = { ...clearedRequest(seg), failures: seg.failures + 1 };
  return seg.retried
    ? { ...base, state: "failed", error: message }
    : { ...base, state: "queued", retried: true, error: undefined };
}

export const segmentGaveUp = (seg: JobSegment, message: string): JobSegment => ({
  ...clearedRequest(seg),
  failures: seg.failures + 1,
  state: "failed",
  error: message,
});

export const requestKept = (item: { requestId?: string }) => Boolean(item.requestId);

export const triedOnceMore = <T extends { requestId?: string }>(item: T) => ({
  ...item,
  retried: true,
  error: undefined,
  lastTryOf: item.requestId,
});

export const onLastTry = (item: { requestId?: string; lastTryOf?: string }) =>
  Boolean(item.requestId) && item.lastTryOf === item.requestId;

export const asksForANewResult = (
  kept: { requestId?: string; model?: string },
  note: string | undefined,
  model: string | undefined,
) => !requestKept(kept) || Boolean(note?.trim()) || (model !== undefined && model !== kept.model);

export function segmentLocalWorkFailed(seg: JobSegment, message: string): JobSegment {
  const failures = seg.failures + 1;
  return seg.retried
    ? { ...seg, failures, state: "failed", error: message }
    : { ...seg, failures, retried: true };
}

export const segmentRetried = (seg: JobSegment): JobSegment =>
  requestKept(seg) ? { ...triedOnceMore(seg), state: "rendering" } : segmentTriedAfresh(seg);

export const segmentWithdrawn = (seg: JobSegment, state: "queued" | "stopped"): JobSegment => ({
  ...clearedRequest(seg),
  state,
});

export const segmentRemade = (seg: JobSegment, pick?: string): JobSegment => ({
  ...segmentTriedAfresh(seg),
  ...(pick ? { pick } : {}),
  clip: undefined,
  clipSec: undefined,
  speech: undefined,
  rate: undefined,
  swap: undefined,
  costUsd: undefined,
  costBilled: undefined,
  failures: 0,
  autoRedos: undefined,
  rejectedClips: undefined,
  cutOffs: undefined,
  mishaps: [],
});

export const segmentTriedAfresh = (seg: JobSegment): JobSegment => ({
  ...clearedRequest(seg),
  state: "queued",
  retried: false,
  error: undefined,
  atLeastSec: undefined,
  rejectedModels: undefined,
});

export const cutOffAskedAgainLonger = (seg: Pick<JobSegment, "retried">, cutOff: boolean) =>
  cutOff && !seg.retried;

export function segmentKept(
  seg: JobSegment,
  heard: { clip: string; clipSec: number; speech: SpeechBounds; cutOff: boolean },
  at = new Date().toISOString(),
): JobSegment {
  const made: JobSegment = {
    ...seg,
    state: "done",
    clip: heard.clip,
    clipSec: heard.clipSec,
    ...spokenAt(seg, heard.speech),
  };
  return heard.cutOff ? withMishaps(made, ["cut-kept"], at, seg.model) : made;
}

export function segmentCutOff(
  seg: JobSegment,
  chosen: string,
  at = new Date().toISOString(),
): JobSegment {
  const asked = seg.seconds ?? wantedSec(seg);
  const model = videoModel(seg.model ?? chosen);
  return {
    ...withMishaps(segmentAttemptFailed(seg, SPEECH_CUT_OFF), ["cut"], at, seg.model),
    costUsd: undefined,
    costBilled: undefined,
    cutOffs: (seg.cutOffs ?? 0) + 1,
    atLeastSec: longerSpeechSec(model, asked),
  };
}

export const SPEECH_LONGER_THAN_PLANNED_TOLERANCE = 1.1;
export const FASTEST_SPEECH_RATE = 1.25;

export function speechRate(
  seg: Pick<SpeechSegment, "text" | "pace">,
  speech: SpeechBounds,
): number {
  const planned = speakingSec(seg);
  const real = speech.end - speech.start;
  if (!(planned > 0) || real <= planned * SPEECH_LONGER_THAN_PLANNED_TOLERANCE) return 1;
  return round3(Math.min(real / planned, FASTEST_SPEECH_RATE));
}

export function spokenAt(
  seg: Pick<SpeechSegment, "text" | "pace">,
  speech: SpeechBounds,
): Pick<JobSegment, "speech" | "rate"> {
  const rate = speechRate(seg, speech);
  return { speech, rate: rate > 1 ? rate : undefined };
}

export const segmentOpen = (s: JobSegment) => s.state === "queued" || s.state === "rendering";

export const QUIETEST_SILENCE_THRESHOLD_DB = -35;
const LOUDEST_SILENCE_THRESHOLD_DB = -20;
const BACKGROUND_PERCENTILE = 0.2;
const SPEECH_PEAKS_STAND_ABOVE_THE_BACKGROUND_RMS_DB = 16;
const SILENT_FRAME_DB = -120;
export const SILENCE_MIN_SEC = 0.3;

export function backgroundLevelDb(frameRmsDb: readonly number[]): number | null {
  if (!frameRmsDb.length) return null;
  const sorted = frameRmsDb
    .map((db) => (Number.isFinite(db) ? db : SILENT_FRAME_DB))
    .sort((a, b) => a - b);
  return sorted[Math.floor(BACKGROUND_PERCENTILE * (sorted.length - 1))] as number;
}

export function silenceThresholdDb(frameRmsDb: readonly number[]): number {
  const background = backgroundLevelDb(frameRmsDb);
  if (background === null) return QUIETEST_SILENCE_THRESHOLD_DB;
  return Math.min(
    LOUDEST_SILENCE_THRESHOLD_DB,
    Math.max(
      QUIETEST_SILENCE_THRESHOLD_DB,
      background + SPEECH_PEAKS_STAND_ABOVE_THE_BACKGROUND_RMS_DB,
    ),
  );
}
const EDGE_SEC = 0.05;
const SOUND_THIS_SHORT_AFTER_THE_LAST_QUIET_IS_NOT_SPEECH_SEC = 0.3;

export function speechBounds(silenceLog: string, clipSec: number): SpeechBounds | null {
  const quiet: { start: number; end: number }[] = [];
  let open: number | null = null;
  for (const m of silenceLog.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const at = Math.min(clipSec, Math.max(0, Number(m[2])));
    if (!Number.isFinite(at)) continue;
    if (m[1] === "start") open = at;
    else {
      quiet.push({ start: open ?? 0, end: at });
      open = null;
    }
  }
  if (open !== null) quiet.push({ start: open, end: clipSec });
  const first = quiet[0];
  const last = quiet.at(-1);
  const start = first && first.start <= EDGE_SEC ? first.end : 0;
  const end =
    last && last.end >= clipSec - SOUND_THIS_SHORT_AFTER_THE_LAST_QUIET_IS_NOT_SPEECH_SEC
      ? last.start
      : clipSec;
  return end - start > EDGE_SEC ? { start, end } : null;
}

export const VOICE_HAS_STOPPED_AFTER_QUIET_SEC = 0.08;

export function trailingQuietSec(
  frameRmsDb: readonly number[],
  thresholdDb: number,
  clipSec: number,
): number {
  if (!frameRmsDb.length) return 0;
  const lastLoud = frameRmsDb.findLastIndex((db) => Number.isFinite(db) && db >= thresholdDb);
  const quietFrames = frameRmsDb.length - 1 - lastLoud;
  return (quietFrames * clipSec) / frameRmsDb.length;
}

export function endingBeforeTrailingQuiet(
  bounds: SpeechBounds,
  quietSec: number,
  clipSec: number,
): SpeechBounds | null {
  const detectorFoundTheEnding = bounds.end < clipSec - EDGE_SEC;
  if (detectorFoundTheEnding) return bounds;
  const end = clipSec - quietSec;
  return end - bounds.start > EDGE_SEC ? { start: bounds.start, end } : null;
}

export const speechCutOff = (bounds: SpeechBounds, clipSec: number) =>
  clipSec - bounds.end < VOICE_HAS_STOPPED_AFTER_QUIET_SEC;

export const SPEECH_LEAD_SEC = 0.15;

export interface HeardSegment {
  id: string;
  line: number;
  text: string;
  clipSec: number;
  speech: SpeechBounds;
  rate?: number;
}

export interface SpeedUp {
  from: number;
  to: number;
  rate: number;
}

export interface SpokenPiece {
  segment: string;
  from: number;
  to: number;
  at: number;
  speedUp?: SpeedUp;
}

const spedSavingSec = (speedUp: SpeedUp | undefined) =>
  speedUp ? (speedUp.to - speedUp.from) * (1 - 1 / speedUp.rate) : 0;

export const pieceSec = (piece: Pick<SpokenPiece, "from" | "to" | "speedUp">) =>
  round3(piece.to - piece.from - spedSavingSec(piece.speedUp));

export function timelineAt(piece: Pick<SpokenPiece, "from" | "at" | "speedUp">, source: number) {
  const sped = piece.speedUp;
  if (!sped || source <= sped.from) return piece.at + source - piece.from;
  const spedSec = (Math.min(source, sped.to) - sped.from) / sped.rate;
  return piece.at + sped.from - piece.from + spedSec + Math.max(0, source - sped.to);
}

export function sourceAt(piece: Pick<SpokenPiece, "from" | "at" | "speedUp">, timeline: number) {
  const sped = piece.speedUp;
  const plain = piece.from + timeline - piece.at;
  if (!sped || plain <= sped.from) return plain;
  const spedStart = timelineAt(piece, sped.from);
  const spedEnd = timelineAt(piece, sped.to);
  if (timeline >= spedEnd) return sped.to + timeline - spedEnd;
  return sped.from + (timeline - spedStart) * sped.rate;
}

export interface DialogueSource {
  dialogue: string;
  pieces: SpokenPiece[];
}

export interface DialogueCut {
  file: string;
  from: number;
  to: number;
  speedUp?: SpeedUp;
}

export function heardOf(segments: readonly JobSegment[]): HeardSegment[] | null {
  const heard = segments.flatMap((s) =>
    s.clipSec && s.speech
      ? [
          {
            id: s.id,
            line: s.line,
            text: s.text,
            clipSec: s.clipSec,
            speech: s.speech,
            ...(s.rate ? { rate: s.rate } : {}),
          },
        ]
      : [],
  );
  return segments.length && heard.length === segments.length ? heard : null;
}

export function dialogueCuts(
  pieces: readonly SpokenPiece[],
  clipOf: (segment: string) => string | undefined,
  before?: DialogueSource,
): DialogueCut[] {
  return pieces.map((piece) => {
    const kept = before?.pieces.find((k) => k.segment === piece.segment);
    if (before && kept) {
      return { file: before.dialogue, from: kept.at, to: round3(kept.at + pieceSec(kept)) };
    }
    const clip = clipOf(piece.segment);
    if (!clip) throw new Error("Thiếu lời nói");
    return {
      file: clip,
      from: piece.from,
      to: piece.to,
      ...(piece.speedUp ? { speedUp: piece.speedUp } : {}),
    };
  });
}

export interface SpeechTimeline {
  pieces: SpokenPiece[];
  dialogueSec: number;
  lineSpans: { start: number; end: number }[];
  timing: { alignment: Alignment; lineChars: LineChars[] };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function speechTimeline(
  segments: readonly HeardSegment[],
  lineCount: number,
): SpeechTimeline {
  const ordered = segments
    .map((s, order) => ({ s, order }))
    .sort((a, b) => a.s.line - b.s.line || a.order - b.order)
    .map(({ s }) => s);
  const pieces: SpokenPiece[] = [];
  const heard = new Map<string, SpeechBounds>();
  let cursor = 0;
  for (const s of ordered) {
    const from = Math.max(0, s.speech.start - SPEECH_LEAD_SEC);
    const to = Math.min(s.clipSec, s.speech.end + SPEECH_LEAD_SEC);
    const speedUp =
      s.rate && s.rate > 1 ? { from: s.speech.start, to: s.speech.end, rate: s.rate } : undefined;
    const exact = { from, at: cursor, speedUp };
    pieces.push({
      segment: s.id,
      from: round3(from),
      to: round3(to),
      at: round3(cursor),
      ...(speedUp ? { speedUp } : {}),
    });
    heard.set(s.id, {
      start: round3(timelineAt(exact, s.speech.start)),
      end: round3(timelineAt(exact, s.speech.end)),
    });
    cursor += to - from - spedSavingSec(speedUp);
  }
  const characters: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const lineChars: LineChars[] = [];
  const lineSpans: { start: number; end: number }[] = [];
  for (let line = 0; line < lineCount; line++) {
    const mine = ordered.filter((s) => s.line === line);
    const begin = characters.length;
    mine.forEach((s, k) => {
      const span = heard.get(s.id) as SpeechBounds;
      if (k > 0) {
        characters.push(" ");
        starts.push(span.start);
        ends.push(span.start);
      }
      const chars = norm(s.text).split("");
      const step = (span.end - span.start) / Math.max(1, chars.length);
      chars.forEach((c, i) => {
        characters.push(c);
        starts.push(round3(span.start + step * i));
        ends.push(round3(span.start + step * (i + 1)));
      });
    });
    lineChars.push({ start: begin, end: characters.length });
    const spans = mine.map((s) => heard.get(s.id) as SpeechBounds);
    lineSpans.push(
      spans.length
        ? {
            start: Math.min(...spans.map((x) => x.start)),
            end: Math.max(...spans.map((x) => x.end)),
          }
        : { start: round3(cursor), end: round3(cursor) },
    );
  }
  return {
    pieces,
    dialogueSec: round3(cursor),
    lineSpans,
    timing: {
      alignment: {
        characters,
        characterStartTimesSeconds: starts,
        characterEndTimesSeconds: ends,
      },
      lineChars,
    },
  };
}

export const cutFrom = (piece: SpokenPiece, spokenStart: number) =>
  round3(sourceAt(piece, spokenStart));
