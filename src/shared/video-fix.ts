import { PACKED_NO_FIX } from "./archive";
import type { ClipRates } from "./cost/clip-rates";
import { costToFinishUsd, shotEstimateUsd } from "./cost/estimate";
import { swapEstimateUsd, swapsTheVoice } from "./cost/swap-cost";
import { withoutCutMarks } from "./download";
import {
  cleanWords,
  splitLineWords,
  waitingDrafts,
  withoutStaleDrafts,
  withWordDraft,
} from "./line-words";
import { plannedShotSec } from "./live-plan";
import { TOO_LONG_TO_SAY } from "./mishaps";
import { segmentEstimateUsd, segmentModelOf } from "./model-requests";
import { currentModelId, type ModelKind } from "./models";
import { lineBlocked, lineRefused, refusedLineRefusal, refusedLines } from "./refused-words";
import { coverageErrors, holdErrors, type PlannedShot, type ShotPlan } from "./shot-plan";
import {
  type DialogueSource,
  heardOf,
  isRead,
  type JobSegment,
  requestKept,
  segmentRemade,
  speechTimeline,
} from "./speech";
import { voiceRedoable } from "./speech-reading";
import {
  cutOf,
  failedSegmentAt,
  frameFor,
  frameIdFor,
  hasInput,
  isGenerated,
  type JobCut,
  type JobFrame,
  type JobShot,
  jobPace,
  madeByProvider,
  resumeJob,
  retryShot,
  segmentAnchor,
  type VideoJob,
  withNote,
  withPick,
  withSpeech,
} from "./video-job";
import { swapFailed, swapping, swapRemade } from "./voice-swap";

export type FixChange =
  | { op: "redo_shot"; shot: number; visual?: string; note?: string; model?: string }
  | { op: "redo_still"; frame: string; note?: string; model?: string }
  | { op: "redo_voice"; shot: number }
  | { op: "replace_line"; line: number; shots: PlannedShot[] }
  | { op: "change_words"; line: number; text: string; note?: string; model?: string };

export const canFix = (job: VideoJob) =>
  !job.dubbed &&
  !job.packedAt &&
  ((job.status === "done" && Boolean(job.final)) || job.status === "review");

const sameLayout = (a: JobShot[], b: JobShot[]) =>
  a.length === b.length &&
  a.every((s, i) => {
    const o = b[i] as JobShot;
    return (
      s.lineIndex === o.lineIndex &&
      s.kind === o.kind &&
      s.characterId === o.characterId &&
      s.route === o.route &&
      s.keyframe === o.keyframe
    );
  });

const OLD_CUT = "Bản này được lưu theo cách dựng cũ, không quay lại được";

export function canUseCut(job: VideoJob, cut: JobCut): boolean {
  return !job.live || Boolean(cut.routes) || sameLayout(job.shots, cut.shots);
}

const withoutCutState = (job: VideoJob): VideoJob => {
  const { subtitles: _, recut: __, recutError: ___, spokenBefore: ____, ...rest } = job;
  return withoutCutMarks(rest);
};

export function withCut(job: VideoJob, cut: JobCut): VideoJob {
  const { routes, ...fields } = cut;
  const next: VideoJob = { ...withoutCutState(job), ...fields };
  if (!job.live) return next;
  if (routes) return { ...next, live: { ...job.live, plan: { ...job.live.plan, routes } } };
  if (sameLayout(job.shots, cut.shots)) return next;
  throw new FixError(OLD_CUT);
}

export const clearShot = (s: JobShot): JobShot => ({
  ...s,
  state: hasInput(s) ? "queued" : "planned",
  clip: undefined,
  clipSec: undefined,
  requestId: undefined,
  submittedAt: undefined,
  sending: undefined,
  resultUrl: undefined,
  costUsd: undefined,
  costBilled: undefined,
  reused: undefined,
  reuseSavedUsd: undefined,
  materialClip: undefined,
  model: undefined,
  rejectedModels: undefined,
  endpoint: undefined,
  retried: false,
  failures: 0,
  mishaps: [],
  error: undefined,
});

const clearFrame = (f: JobFrame, note?: string, model?: string): JobFrame => ({
  ...withPick(withNote(f, note), model),
  model: undefined,
  file: undefined,
  plate: undefined,
  source: undefined,
  requestId: undefined,
  submittedAt: undefined,
  sending: undefined,
  resultUrl: undefined,
  costUsd: undefined,
  costBilled: undefined,
  retried: false,
  redone: false,
  firstTake: undefined,
  check: undefined,
  mishaps: [],
  error: undefined,
  materialFile: undefined,
  reuseSavedUsd: undefined,
  ...(f.material ? { fresh: true } : {}),
});

const freshFrame = (f: JobFrame): JobFrame => (f.material ? { ...f, fresh: true } : f);

export class FixError extends Error {}

export function applyFix(job: VideoJob, changes: FixChange[], now: string): VideoJob {
  if (job.dubbed) throw new FixError(MADE_THE_OLD_WAY);
  if (job.packedAt) throw new FixError(PACKED_NO_FIX);
  const rewording = rewordsRefusedLines(job, changes);
  if (!canFix(job) && !rewording) throw new FixError(notFixableNow(job));
  if (!changes.length) throw new FixError("Không có gì để sửa");
  if (changes.some((c) => !FIX_OPS.includes(c.op))) throw new FixError(SPEECH_FIXED);
  if (changes.some((c) => speechFixRefused(job, c))) throw new FixError(SPEECH_FIXED);
  if (changes.some((c) => c.op === "change_words") && !wordsChangeable(job) && !rewording) {
    throw new FixError(WORDS_ONLY_ON_A_FINISHED_VIDEO);
  }
  const lines = changes.flatMap((c) => (c.op === "change_words" ? [c.line] : []));
  if (new Set(lines).size !== lines.length) throw new FixError(ONE_CHANGE_PER_LINE);
  let next: VideoJob = {
    ...withoutCutState(job),
    rev: (job.rev ?? 0) + 1,
    ...(job.final
      ? { previous: cutOf(job), final: undefined, finalSec: undefined, cutRev: undefined }
      : {}),
  };
  for (const change of changes) next = applyChange(next, change);
  next = rewording
    ? withRefusedLinesReworded(job, withSpeech(next))
    : withSpeechRemade(job, withSpeech(next));
  const fixed: VideoJob = {
    ...withoutStaleDrafts(next),
    status: "waiting",
    queuedAt: now,
    updatedAt: now,
    atCeiling: undefined,
    error: undefined,
    phaseStartedAt: undefined,
    assembleProgress: undefined,
  };
  return rewording ? resumeJob({ ...fixed, status: "failed", queuedAt: job.queuedAt }, now) : fixed;
}

const NOT_FIXABLE_NOW = "Video này đang được tạo, chưa sửa được";

function notFixableNow(job: VideoJob): string {
  const refused = refusedLines(job)[0];
  return refused && !makingNow(job) ? refusedLineRefusal(refused) : NOT_FIXABLE_NOW;
}

const makingNow = (job: VideoJob) => job.status === "running" || job.status === "waiting";

export const refusedLinesRewordable = (job: VideoJob) =>
  !job.dubbed &&
  !job.packedAt &&
  (job.status === "failed" || job.status === "stopped") &&
  refusedLines(job).length > 0;

export function rewordsRefusedLines(job: VideoJob, changes: readonly FixChange[]): boolean {
  if (canFix(job) || !refusedLinesRewordable(job) || !changes.length) return false;
  return changes.every((c) => c.op === "change_words" && lineRefused(job, c.line));
}

export const lineWordsDraftable = (job: VideoJob, line: number) =>
  wordsChangeable(job) || (!job.dubbed && !job.packedAt && lineRefused(job, line));

function withRefusedLinesReworded(before: VideoJob, job: VideoJob): VideoJob {
  if (before.dialogue) return withSpeechRemade(before, job);
  if (!job.spokenBefore) return job;
  const kept = new Set((job.segments ?? []).filter(segmentDone).map((s) => s.id));
  return {
    ...job,
    spokenBefore: {
      ...job.spokenBefore,
      pieces: job.spokenBefore.pieces.filter((p) => kept.has(p.segment)),
    },
  };
}

const SPEECH_FIXED = "Chưa sửa được phần lời nói của video";

const FIX_OPS: readonly string[] = [
  "redo_shot",
  "redo_still",
  "redo_voice",
  "replace_line",
  "change_words",
];

const WORDS_ONLY_ON_A_FINISHED_VIDEO = "Chỉ đổi lời được trên video đã xong";
const ONE_CHANGE_PER_LINE = "Mỗi câu chỉ đổi lời một lần trong một lần sửa";

export const wordsChangeable = (job: VideoJob) =>
  canFix(job) && job.status === "done" && Boolean(job.final);

export const MADE_THE_OLD_WAY = "Video làm theo cách cũ";

const speechExists = (job: VideoJob) =>
  (job.segments ?? []).some((s) => s.requestId || s.clip || s.state !== "queued");

export const speechFixRefused = (job: VideoJob, change: FixChange) =>
  speechExists(job) && change.op === "replace_line";

const SPEECH_MADE_THE_OLD_WAY = "Lời nói của bản này dựng theo cách cũ nên chưa làm lại được";

const DIALOGUE_MATCH_SEC = 0.01;

export function dialogueBefore(job: VideoJob, remade: ReadonlySet<string>): DialogueSource {
  const heard = heardOf(job.segments ?? []);
  if (!job.dialogue || !heard) throw new FixError(SPEECH_MADE_THE_OLD_WAY);
  const timeline = speechTimeline(heard, job.lines.length);
  const drift = Math.abs(timeline.dialogueSec - (job.dialogueSec ?? timeline.dialogueSec));
  if (drift > DIALOGUE_MATCH_SEC) throw new FixError(SPEECH_MADE_THE_OLD_WAY);
  return {
    dialogue: job.dialogue,
    pieces: timeline.pieces.filter((p) => !remade.has(p.segment)),
  };
}

const segmentDone = (s: JobSegment) => s.state === "done" && Boolean(s.clipSec && s.speech);

function withSpeechRemade(before: VideoJob, job: VideoJob): VideoJob {
  const wasDone = new Set((before.segments ?? []).filter(segmentDone).map((s) => s.id));
  const remade = (job.segments ?? []).filter((s) => wasDone.has(s.id) && !segmentDone(s));
  if (!remade.length) return job;
  const remadeIds = new Set(remade.map((s) => s.id));
  const lines = new Set(remade.map((s) => s.line));
  const speakerOf = (segments: JobSegment[]) =>
    new Set(segments.flatMap((s) => (s.speakerShot === null ? [] : [s.speakerShot])));
  const remadeSpeakers = speakerOf(remade);
  const keptSpeakers = speakerOf((job.segments ?? []).filter((s) => !remadeIds.has(s.id)));
  const recut = (s: JobShot) =>
    s.state === "done" &&
    (remadeSpeakers.has(s.index) ||
      (lines.has(s.lineIndex) && !madeByProvider(s) && !keptSpeakers.has(s.index)));
  return {
    ...job,
    spokenBefore: dialogueBefore(before, remadeIds),
    dialogue: undefined,
    dialogueSec: undefined,
    lineSpans: undefined,
    shots: job.shots.map((s) => (recut(s) || s.state === "queued" ? toPlaceAgain(s) : s)),
  };
}

const toPlaceAgain = (s: JobShot): JobShot => ({
  ...clearShot(s),
  state: "planned",
  start: undefined,
  end: undefined,
  cutFrom: undefined,
});

const remakeSegmentsOf = (segments: JobSegment[] | undefined, frameId: string) =>
  segments?.map((g) =>
    g.frame === frameId && !isRead(g) && segmentDone(g) ? segmentRemade(g) : g,
  );

export const voiceSegmentAt = (job: Pick<VideoJob, "segments">, index: number) =>
  job.segments?.find((g) => g.shots.includes(index) && voiceRedoable(g));

const NO_VOICE_TO_REDO = "Cảnh này không có giọng làm lại riêng được";

function redoVoice(job: VideoJob, index: number): VideoJob {
  const segment = voiceSegmentAt(job, index);
  if (!segment) throw new FixError(NO_VOICE_TO_REDO);
  return {
    ...job,
    segments: job.segments?.map((g) =>
      g.id !== segment.id ? g : swapping(g) ? swapRemade(g) : segmentRemade(g),
    ),
  };
}

const joinedWishes = (...wishes: (string | undefined)[]) =>
  wishes
    .map((w) => w?.trim())
    .filter(Boolean)
    .join(". ");

function remakeSpeech(
  job: VideoJob,
  shot: JobShot,
  visual?: string,
  note?: string,
  model?: string,
): VideoJob {
  const pick = checkedModel("speech", model);
  const wish = joinedWishes(visual, note);
  return {
    ...job,
    shots: job.shots.map((s) => (s.index === shot.index ? withNote(s, wish) : s)),
    segments: job.segments?.map((g) => (g.id === shot.speech ? segmentRemade(g, pick) : g)),
  };
}

function applyChange(job: VideoJob, change: FixChange): VideoJob {
  switch (change.op) {
    case "redo_shot":
      return redoShot(job, change.shot, change.visual, change.note, change.model);
    case "redo_still":
      return redoStill(job, change.frame, change.note, change.model);
    case "redo_voice":
      return redoVoice(job, change.shot);
    case "replace_line":
      return replaceLine(job, change.line, change.shots);
    case "change_words":
      return changeWords(job, change.line, change.text, change.note, change.model);
  }
}

function shotAt(job: VideoJob, index: number): JobShot {
  const shot = job.shots[index];
  if (!shot) throw new FixError(`Không có cảnh ${index + 1}. Video có ${job.shots.length} cảnh.`);
  return shot;
}

const UNKNOWN_MODEL = "Không tìm thấy mô hình này";

function checkedModel(kind: ModelKind, model: string | undefined): string | undefined {
  if (model === undefined) return undefined;
  const current = currentModelId(kind, model);
  if (!current) throw new FixError(UNKNOWN_MODEL);
  return current;
}

function redoShot(
  job: VideoJob,
  index: number,
  visual?: string,
  note?: string,
  model?: string,
): VideoJob {
  const shot = shotAt(job, index);
  const spoken = job.segments?.find((g) => g.id === shot.speech);
  if (spoken && segmentDone(spoken)) return remakeSpeech(job, shot, visual, note, model);
  const withVisual = (s: JobShot) =>
    s.index === index && visual?.trim() ? { ...s, visual: visual.trim() } : s;
  if (madeByProvider(shot)) {
    const pick = checkedModel("motion", model);
    const frame = frameFor(job, shot);
    return {
      ...job,
      frames: job.frames.map((f) => (f.id === frame?.id && shot.reused ? freshFrame(f) : f)),
      shots: job.shots.map((s) =>
        s.index === index ? clearShot(withPick(withNote(withVisual(s), note), pick)) : s,
      ),
    };
  }
  const frame = frameFor(job, shot);
  if (!frame || !isGenerated(job)) {
    throw new FixError(`Cảnh ${index + 1} dùng ảnh gốc của sản phẩm nên không tạo lại được`);
  }
  const pick = checkedModel("image", model);
  return {
    ...job,
    frames: job.frames.map((f) => (f.id === frame.id ? clearFrame(f, note, pick) : f)),
    shots: job.shots.map((s) =>
      frameIdFor(s) === frame.id ? clearShot(withVisual(s)) : withVisual(s),
    ),
    segments: remakeSegmentsOf(job.segments, frame.id),
  };
}

function redoStill(job: VideoJob, frameId: string, note?: string, model?: string): VideoJob {
  const frame = job.frames.find((f) => f.id === frameId);
  if (!frame) throw new FixError("Không tìm thấy khung hình này");
  if (!isGenerated(job)) {
    throw new FixError("Khung hình này là ảnh gốc nên không tạo lại được");
  }
  const pick = checkedModel("image", model);
  return {
    ...job,
    frames: job.frames.map((f) => (f.id === frameId ? clearFrame(f, note, pick) : f)),
    shots: job.shots.map((s) => (frameIdFor(s) === frameId ? clearShot(s) : s)),
    segments: remakeSegmentsOf(job.segments, frameId),
  };
}

const LINE_EMPTY = "Câu thoại đang trống";
const WORDS_SAME = "Lời thoại không đổi";
const NO_SPEECH_IN_LINE = "Câu này không có lời nói để làm lại";
const REFUSED_PART_UNCHANGED = (line: number) => `Phần bị từ chối của câu ${line + 1} chưa đổi lời`;
const WORDS_DO_NOT_SPLIT =
  "Lời mới không chia được cho các cảnh của câu này. Giữ dấu câu ở chỗ chuyển cảnh.";

const withTexts = <T extends { text: string }>(list: T[], texts: ReadonlyMap<number, string>) =>
  list.map((item, i) => {
    const text = texts.get(i);
    return text === undefined ? item : { ...item, text };
  });

function withPlanTexts(job: VideoJob, texts: ReadonlyMap<number, string>): Partial<VideoJob> {
  const plan = job.plan && { ...job.plan, shots: withTexts(job.plan.shots, texts) };
  const live = job.live && {
    ...job.live,
    plan: {
      ...job.live.plan,
      shots: { ...job.live.plan.shots, shots: withTexts(job.live.plan.shots.shots, texts) },
    },
  };
  return { ...(plan ? { plan } : {}), ...(live ? { live } : {}) };
}

const silentClipTooShort = (job: VideoJob, shot: JobShot, text: string) =>
  madeByProvider(shot) &&
  shot.state === "done" &&
  shot.clipSec !== undefined &&
  plannedShotSec({ text, hold: shot.hold }, jobPace(job)) > shot.clipSec;

function changeWords(
  job: VideoJob,
  line: number,
  text: string,
  note?: string,
  model?: string,
): VideoJob {
  const current = job.lines[line];
  if (!current) throw new FixError(`Không có câu thoại ${line + 1}`);
  const words = cleanWords(text);
  if (!words) throw new FixError(LINE_EMPTY);
  const segments = (job.segments ?? []).filter((g) => g.line === line);
  const refused = segments.some(lineBlocked);
  if (words === cleanWords(current.text)) {
    throw new FixError(refused ? refusedLineRefusal({ line, words }) : WORDS_SAME);
  }
  if (!segments.some(segmentDone) && !refused) throw new FixError(NO_SPEECH_IN_LINE);
  const own = job.shots.filter((s) => s.lineIndex === line);
  const parts = splitLineWords(
    own.map((s) => s.text),
    words,
  );
  if (!parts) throw new FixError(WORDS_DO_NOT_SPLIT);
  const pick = checkedModel("speech", model);
  const texts = new Map<number, string>();
  own.forEach((s, k) => {
    const part = parts[k] as string;
    if (part !== cleanWords(s.text)) texts.set(s.index, part);
  });
  const textOf = (index: number) => texts.get(index) ?? (job.shots[index] as JobShot).text;
  const changed = segments.filter(
    (g) => cleanWords(g.shots.map(textOf).join(" ")) !== cleanWords(g.text),
  );
  const anchors = new Set(changed.map(segmentAnchor));
  const remade = new Map(
    changed.map((g) => [
      g.id,
      { ...segmentRemade(g, pick), text: cleanWords(g.shots.map(textOf).join(" ")) },
    ]),
  );
  const next: VideoJob = {
    ...job,
    ...withPlanTexts(job, texts),
    lines: job.lines.map((l, i) => (i === line ? { ...l, text: words } : l)),
    shots: job.shots.map((s) => {
      const part = texts.get(s.index);
      const worded = part === undefined ? s : { ...s, text: part };
      const noted = anchors.has(s.index) ? withNote({ ...worded, note: undefined }, note) : worded;
      return part !== undefined && silentClipTooShort(job, s, part) ? clearShot(noted) : noted;
    }),
    segments: job.segments?.map((g) => remade.get(g.id) ?? g),
  };
  for (const g of remade.values()) {
    if (!segmentModelOf(next, g)) throw new FixError(TOO_LONG_TO_SAY);
  }
  if ((next.segments ?? []).some((g) => g.line === line && lineBlocked(g))) {
    throw new FixError(REFUSED_PART_UNCHANGED(line));
  }
  return next;
}

export function wordChanges(
  job: VideoJob,
  line: number,
  typed: string,
  extra: { note?: string; model?: string } = {},
): FixChange[] {
  return waitingDrafts(withWordDraft(job, line, typed)).map((d) => ({
    op: "change_words",
    line: d.line,
    text: d.text,
    ...(d.line === line ? extra : {}),
  }));
}

export function fixScenes(job: VideoJob, changes: FixChange[], now: string): number[] {
  const fixed = applyFix(job, changes, now);
  const speaking = new Set(
    (fixed.segments ?? []).filter((g) => !segmentDone(g)).flatMap((g) => g.shots),
  );
  return fixed.shots
    .filter((s) => speaking.has(s.index) || (madeByProvider(s) && s.state !== "done"))
    .map((s) => s.index);
}

const sameShot = (old: JobShot, p: PlannedShot) =>
  old.kind === p.kind &&
  old.characterId === p.characterId &&
  old.framing === p.framing &&
  old.text === p.text &&
  old.productId === p.productId &&
  (madeByProvider(old) || old.visual === p.visual);

function replaceLine(job: VideoJob, line: number, parts: PlannedShot[]): VideoJob {
  const plan = job.plan;
  if (!plan || !job.lines[line]) throw new FixError(`Không có câu thoại ${line + 1}`);
  const before = plan.shots.filter((s) => s.line < line);
  const after = plan.shots.filter((s) => s.line > line);
  const replaced = plan.shots.filter((s) => s.line === line);
  const planned = [...before, ...parts.map((p) => ({ ...p, line })), ...after];
  const errors = [...coverageErrors(planned, job.lines), ...holdErrors(planned)];
  if (errors.length) throw new FixError(errors.join(" "));
  for (const p of parts) {
    const speaker = job.lines[line]?.characterId;
    if (p.kind === "speaker" && p.characterId !== speaker) {
      throw new FixError("A speaker shot must show the person saying the line.");
    }
    if (p.kind === "listener" && (!p.characterId || p.characterId === speaker)) {
      throw new FixError("A listener shot must show someone other than the speaker.");
    }
    if (!job.useEnvironment && (p.kind === "wide" || (p.kind === "detail" && !p.productId))) {
      throw new FixError("Series chưa có bối cảnh nên chưa có cảnh rộng hay cảnh cận đồ vật");
    }
  }

  const delta = parts.length - replaced.length;
  const spare = job.shots.filter((s) => s.lineIndex === line);
  const origin = new Map<number, number>();
  const shots: JobShot[] = planned.map((p, index) => {
    let old: JobShot | undefined;
    if (p.line < line) old = job.shots[index];
    else if (p.line > line) old = job.shots[index - delta];
    else {
      const at = spare.findIndex((s) => sameShot(s, p));
      if (at >= 0) old = spare.splice(at, 1)[0];
    }
    if (old) {
      origin.set(index, old.index);
      const sameLengthSoReused = (old.hold ?? 0) === (p.hold ?? 0);
      return sameLengthSoReused
        ? { ...old, index }
        : { ...clearShot({ ...old, index }), hold: p.hold };
    }
    return {
      index,
      kind: p.kind,
      framing: p.framing,
      lineIndex: p.line,
      characterId: p.characterId,
      speaker: job.lines[p.line]?.speaker ?? "",
      text: p.text,
      visual: p.visual,
      productId: p.productId,
      ...(p.hold ? { hold: p.hold } : {}),
      ...plannedStart(job, p),
      state: "planned",
      retried: false,
      failures: 0,
    };
  });
  const holdsOf = (list: { hold?: number }[]) => list.map((s) => s.hold ?? 0).join();
  const placed =
    holdsOf(replaced) === holdsOf(parts)
      ? shots
      : shots.map((s) => ({
          ...s,
          start: undefined,
          end: undefined,
          state: s.state === "queued" ? ("planned" as const) : s.state,
        }));

  const pictured = new Set(placed.filter((s) => s.keyframe).map(frameIdFor));
  const frames: JobFrame[] = job.frames.filter(
    (f) => f.kind === "wide" || f.kind === "character" || pictured.has(f.id),
  );
  const add = (frame: JobFrame) => {
    if (!frames.some((f) => f.id === frame.id)) frames.push(frame);
  };
  for (const shot of placed) {
    const id = frameIdFor(shot);
    if (shot.kind === "wide") {
      add({ id, kind: "wide", retried: false });
      frames.sort((a, b) => Number(b.kind === "wide") - Number(a.kind === "wide"));
    } else if ((madeByProvider(shot) || shot.speech) && shot.characterId) {
      add({ id, kind: "character", characterId: shot.characterId, retried: false });
    } else if (shot.kind === "detail") {
      const from = origin.get(shot.index);
      const old =
        from === undefined
          ? undefined
          : job.frames.find((f) => f.id === frameIdFor(job.shots[from] as JobShot));
      add(
        old
          ? { ...old, id, shot: shot.index }
          : shot.productId
            ? { id, kind: "product", shot: shot.index, productId: shot.productId, retried: false }
            : { id, kind: "detail", shot: shot.index, retried: false },
      );
    }
  }

  const lastOld = before.length + replaced.length - 1;
  const nextPlan: ShotPlan = {
    ...plan,
    shots: planned,
    stateChanges: plan.stateChanges.map((c) =>
      c.fromShot > lastOld ? { ...c, fromShot: c.fromShot + delta } : c,
    ),
  };
  return { ...job, plan: nextPlan, shots: placed, frames, ...liveAfterFix(job, placed, origin) };
}

function plannedStart(job: VideoJob, p: PlannedShot): Pick<JobShot, "keyframe" | "route"> {
  const live = job.live;
  if (!live) return {};
  const pictures = live.plan.keyframes;
  if (p.kind === "wide") {
    const master = pictures.find((k) => k.kind === "master");
    return master ? { keyframe: master.id, route: "still-move" } : {};
  }
  if ((p.kind === "speaker" || p.kind === "listener") && p.characterId) {
    const own = pictures.filter((k) => k.kind === "character" && k.characterId === p.characterId);
    const medium = (framing: string) => /medium/i.test(framing);
    const pick = own.find((k) => medium(k.framing) === (p.framing === "medium_close")) ?? own[0];
    if (!pick) return {};
    return { keyframe: pick.id, route: p.kind === "speaker" ? "lip-sync" : "still-move" };
  }
  return {};
}

function liveAfterFix(
  job: VideoJob,
  shots: JobShot[],
  origin: Map<number, number>,
): Pick<VideoJob, "live"> {
  const live = job.live;
  if (!live) return {};
  const routes = shots.map((s) => {
    const from = origin.get(s.index);
    const kept = from === undefined ? undefined : live.plan.routes[from];
    if (kept) return kept;
    const keyframe = s.keyframe ?? null;
    if (s.route === "lip-sync") {
      const same = live.plan.routes.find(
        (r, i) => r.route === "lip-sync" && job.shots[i]?.characterId === s.characterId,
      );
      const any = same ?? live.plan.routes.find((r) => r.route === "lip-sync");
      if (any) return { ...any, keyframe };
    }
    return { route: s.route ?? ("still-move" as const), keyframe, endpoint: null, input: null };
  });
  return { live: { ...live, plan: { ...live.plan, routes } } };
}

export function fixPriceUsd(
  job: VideoJob,
  changes: FixChange[],
  now: string,
  rates: ClipRates,
): number {
  const after = costToFinishUsd(applyFix(job, changes, now), rates) ?? 0;
  const before = rewordsRefusedLines(job, changes) ? 0 : (costToFinishUsd(job, rates) ?? 0);
  return Math.max(0, after - before);
}

export function fixScope(job: VideoJob, changes: FixChange[], now: string) {
  const fixed = applyFix(job, changes, now);
  const before = new Set(job.shots.filter((s) => s.state === "done").map((s) => s.clip));
  return {
    shots: fixed.shots.filter((s) => s.state !== "done" || !before.has(s.clip)).length,
    stills: fixed.frames.filter((f) => !f.file && isGenerated(fixed)).length,
  };
}

export const settled = (job: VideoJob) =>
  !job.shots.some((s) => s.state === "rendering") &&
  !job.frames.some((f) => !f.file && f.requestId && !f.error) &&
  !(job.segments ?? []).some(segmentAtWork);

const segmentAtWork = (s: JobSegment) =>
  swapping(s)
    ? s.swap.state === "queued" || s.swap.state === "rendering" || Boolean(s.swap.sending)
    : s.state === "rendering" || Boolean(s.sending);

export const previousIsNewer = (job: VideoJob) => (job.previous?.cutRev ?? 0) > (job.cutRev ?? 0);

export const canRestore = (job: VideoJob) =>
  !job.dubbed &&
  Boolean(job.previous?.final && canUseCut(job, job.previous)) &&
  settled(job) &&
  job.status !== "running" &&
  job.status !== "waiting";

export function restorePrevious(job: VideoJob, now: string): VideoJob {
  if (!job.previous?.final) throw new FixError("Không có bản trước");
  if (!canUseCut(job, job.previous)) throw new FixError(OLD_CUT);
  if (!canRestore(job)) throw new FixError("Đợi các cảnh đang quay xong rồi thử lại");
  const next: VideoJob = { ...withCut(job, job.previous), previous: cutOf(job) };
  return {
    ...withoutStaleDrafts(next),
    status: "done",
    updatedAt: now,
    error: undefined,
    assembleProgress: undefined,
  };
}

function clipAndSwapUsd(job: VideoJob, segment: JobSegment, rates: ClipRates): number | null {
  const clip = segmentEstimateUsd(job, segment, rates);
  if (clip === null || !swapsTheVoice(job, segment)) return clip;
  return clip + swapEstimateUsd(job, segment);
}

export function retryPriceUsd(
  job: VideoJob,
  index: number,
  rates: ClipRates,
  note?: string,
  model?: string,
): number | null {
  const next = retryShot(job, index, new Date().toISOString(), note, model);
  const segment = failedSegmentAt(job, index);
  const retried = segment && next.segments?.find((s) => s.id === segment.id);
  if (retried && swapping(retried) && swapFailed(segment)) {
    return requestKept(retried.swap) ? 0 : swapEstimateUsd(next, retried);
  }
  if (retried) return requestKept(retried) ? 0 : clipAndSwapUsd(next, retried, rates);
  const shot = next.shots[index];
  if (shot && requestKept(shot)) return 0;
  return shot && madeByProvider(shot) ? shotEstimateUsd(next, shot, rates) : null;
}
