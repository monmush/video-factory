import type { JobSound } from "./sound";
import { isRead, type JobSegment } from "./speech";
import { READ_PURPOSE } from "./speech-reading";
import {
  type JobFrame,
  type JobShot,
  type JobStep,
  plannedFrame,
  type VideoJob,
} from "./video-job";
import type { JobVoice } from "./voice-step";
import { SWAP_PURPOSE, type VoiceSwap } from "./voice-swap";

export interface RequestRecord {
  at: string;
  requestId: string;
  provider?: string;
  endpoint?: string;
  purpose?: string;
  sessionId?: string;
  scriptId?: string;
  frame?: string;
  shot?: number;
  sound?: string;
  segment?: string;
  voice?: string;
  attempt?: string;
  model?: string;
  seconds?: number;
  sampleSec?: number;
  failed?: boolean;
}

function parseLineCutOffByACrashAsNothing<T>(line: string): T[] {
  try {
    return [JSON.parse(line) as T];
  } catch {
    return [];
  }
}

export const parseLines = <T>(text: string): T[] =>
  text
    .split("\n")
    .filter((line) => line.trim())
    .flatMap((line) => parseLineCutOffByACrashAsNothing<T>(line));

export function openRequests(
  requests: readonly RequestRecord[],
  usage: readonly { requestId?: string }[],
): RequestRecord[] {
  const settled = new Set<string>();
  for (const u of usage) if (u.requestId) settled.add(u.requestId);
  for (const r of requests) if (r.failed) settled.add(r.requestId);
  return requests.filter((r) => !r.failed && r.requestId && !settled.has(r.requestId));
}

const latest = (records: RequestRecord[]) =>
  records.reduce<RequestRecord | undefined>(
    (best, r) => (!best || r.at.localeCompare(best.at) > 0 ? r : best),
    undefined,
  );

export function withSending(
  job: VideoJob,
  step: JobStep,
  attempt: string,
  priceUsd: number,
): VideoJob {
  const marked = withMark(job, step, attempt);
  const reserved = Object.fromEntries(
    sendingMarks(marked).map((mark) => [
      mark,
      mark === attempt ? priceUsd : (job.reservedUsd?.[mark] ?? 0),
    ]),
  );
  return { ...marked, reservedUsd: reserved };
}

export const withoutSending = (job: VideoJob, step: JobStep): VideoJob =>
  withMark(job, step, undefined);

export const reservedUsd = (job: VideoJob): number =>
  sendingMarks(job).reduce((n, mark) => n + (job.reservedUsd?.[mark] ?? 0), 0);

function withMark(job: VideoJob, step: JobStep, attempt: string | undefined): VideoJob {
  if ("voice" in step) {
    return {
      ...job,
      voices: job.voices?.map((v) =>
        v.characterId === step.voice ? { ...v, sending: attempt } : v,
      ),
    };
  }
  if ("segment" in step) {
    return {
      ...job,
      segments: job.segments?.map((s) => (s.id === step.segment ? { ...s, sending: attempt } : s)),
    };
  }
  if ("swap" in step) {
    return {
      ...job,
      segments: job.segments?.map((s) =>
        s.id === step.swap && s.swap ? { ...s, swap: { ...s.swap, sending: attempt } } : s,
      ),
    };
  }
  if ("sound" in step) {
    return {
      ...job,
      sounds: (job.sounds ?? []).map((s) => (s.id === step.sound ? { ...s, sending: attempt } : s)),
    };
  }
  if ("frame" in step) {
    return {
      ...job,
      frames: job.frames.map((f) => (f.id === step.frame ? { ...f, sending: attempt } : f)),
    };
  }
  return {
    ...job,
    shots: job.shots.map((s) => (s.index === step.shot ? { ...s, sending: attempt } : s)),
  };
}

export function sendingOf(job: VideoJob, step: JobStep): string | undefined {
  if ("voice" in step) return job.voices?.find((v) => v.characterId === step.voice)?.sending;
  if ("swap" in step) return job.segments?.find((s) => s.id === step.swap)?.swap?.sending;
  if ("segment" in step) return job.segments?.find((s) => s.id === step.segment)?.sending;
  if ("sound" in step) return job.sounds?.find((s) => s.id === step.sound)?.sending;
  if ("frame" in step) return job.frames.find((f) => f.id === step.frame)?.sending;
  return job.shots.find((s) => s.index === step.shot)?.sending;
}

const frameWouldBeSentAgain = (f: JobFrame) => !f.file && !f.requestId && !f.resultUrl;
const shotWouldBeSentAgain = (s: JobShot) =>
  (s.state === "queued" || s.state === "stopped") && !s.requestId && !s.clip && !s.resultUrl;
const soundWouldBeSentAgain = (s: JobSound) => !s.requestId && !s.file && !s.dropped;
const swapWouldBeSentAgain = (swap: VoiceSwap) =>
  !swap.requestId && !swap.resultUrl && (swap.state === "queued" || swap.state === "stopped");
const segmentWouldBeSentAgain = (s: JobSegment) =>
  !s.requestId && !s.clip && !s.resultUrl && (s.state === "queued" || s.state === "stopped");
const voiceWouldBeSentAgain = (v: JobVoice) => !v.requestId && !v.ready;

export function sendingMarks(job: VideoJob): string[] {
  const items: { sending?: string }[] = [
    ...job.frames,
    ...job.shots,
    ...(job.voices ?? []),
    ...(job.segments ?? []),
    ...(job.segments ?? []).flatMap((s) => (s.swap ? [s.swap] : [])),
    ...(job.sounds ?? []),
  ];
  return items.flatMap((item) => (item.sending ? [item.sending] : []));
}

function withoutMark<T extends { sending?: string }>(item: T): T {
  const { sending: _, ...rest } = item;
  return rest as T;
}

function frameWith(job: VideoJob, f: JobFrame, record: RequestRecord | undefined): JobFrame {
  const rest = withoutMark(f);
  if (!record || !frameWouldBeSentAgain(f)) return rest;
  const planned = plannedFrame(job, f);
  const pollEndpointUnknown = planned && !record.endpoint;
  if (pollEndpointUnknown) return rest;
  return {
    ...rest,
    requestId: record.requestId,
    submittedAt: record.at,
    ...(planned ? { endpoint: record.endpoint } : {}),
    ...(record.model ? { model: record.model } : {}),
  };
}

function shotWith(s: JobShot, record: RequestRecord | undefined): JobShot {
  const rest = withoutMark(s);
  if (!record?.endpoint || !shotWouldBeSentAgain(s)) return rest;
  return {
    ...rest,
    state: "rendering",
    requestId: record.requestId,
    submittedAt: record.at,
    endpoint: record.endpoint,
    ...(record.model ? { model: record.model } : {}),
    ...(record.seconds ? { seconds: record.seconds } : {}),
  };
}

function soundWith(s: JobSound, record: RequestRecord | undefined): JobSound {
  const rest = withoutMark(s);
  if (!record?.endpoint || !soundWouldBeSentAgain(s)) return rest;
  return {
    ...rest,
    requestId: record.requestId,
    submittedAt: record.at,
    ...(record.model ? { model: record.model } : {}),
  };
}

function swapWith(swap: VoiceSwap, record: RequestRecord | undefined): VoiceSwap {
  const rest = withoutMark(swap);
  if (!record || !swapWouldBeSentAgain(swap)) return rest;
  return {
    ...rest,
    state: "rendering",
    requestId: record.requestId,
    submittedAt: record.at,
    ...(record.sampleSec ? { sampleSec: record.sampleSec } : {}),
  };
}

function segmentWith(s: JobSegment, record: RequestRecord | undefined): JobSegment {
  const rest = withoutMark(s);
  if (!record?.model || !segmentWouldBeSentAgain(s)) return rest;
  return {
    ...rest,
    state: "rendering",
    requestId: record.requestId,
    submittedAt: record.at,
    model: record.model,
    ...(record.seconds ? { seconds: record.seconds } : {}),
  };
}

function voiceWith(v: JobVoice, record: RequestRecord | undefined): JobVoice {
  const rest = withoutMark(v);
  if (!record || !voiceWouldBeSentAgain(v)) return rest;
  return { ...rest, requestId: record.requestId, submittedAt: record.at };
}

const markedFor = (item: { sending?: string }, record: RequestRecord) =>
  Boolean(item.sending) && item.sending === record.attempt;

export function attachRecord(job: VideoJob, step: JobStep, record: RequestRecord): VideoJob {
  if ("voice" in step) {
    return {
      ...job,
      voices: job.voices?.map((v) =>
        v.characterId === step.voice && markedFor(v, record) ? voiceWith(v, record) : v,
      ),
    };
  }
  if ("swap" in step) {
    return {
      ...job,
      segments: job.segments?.map((s) =>
        s.id === step.swap && s.swap && markedFor(s.swap, record)
          ? { ...s, swap: swapWith(s.swap, record) }
          : s,
      ),
    };
  }
  if ("segment" in step) {
    return {
      ...job,
      segments: job.segments?.map((s) =>
        s.id === step.segment && markedFor(s, record) ? segmentWith(s, record) : s,
      ),
    };
  }
  if ("sound" in step) {
    return {
      ...job,
      sounds: job.sounds?.map((s) =>
        s.id === step.sound && markedFor(s, record) ? soundWith(s, record) : s,
      ),
    };
  }
  if ("frame" in step) {
    return {
      ...job,
      frames: job.frames.map((f) =>
        f.id === step.frame && markedFor(f, record) ? frameWith(job, f, record) : f,
      ),
    };
  }
  return {
    ...job,
    shots: job.shots.map((s) =>
      s.index === step.shot && markedFor(s, record) ? shotWith(s, record) : s,
    ),
  };
}

export interface Reconciled {
  job: VideoJob;
  attached: string[];
}

export function reconcileJob(
  job: VideoJob,
  open: readonly RequestRecord[],
  uncertain: ReadonlySet<string> = new Set(),
): Reconciled {
  const known = new Set<string>();
  for (const f of job.frames) if (f.requestId) known.add(f.requestId);
  for (const s of job.shots) if (s.requestId) known.add(s.requestId);
  for (const s of job.sounds ?? []) if (s.requestId) known.add(s.requestId);
  for (const s of job.segments ?? []) if (s.requestId) known.add(s.requestId);
  for (const s of job.segments ?? []) if (s.swap?.requestId) known.add(s.swap.requestId);
  for (const v of job.voices ?? []) if (v.requestId) known.add(v.requestId);
  const carriesAnAttemptMark = (r: RequestRecord) => Boolean(r.attempt);
  const mine = open.filter(
    (r) =>
      r.sessionId === job.sessionId &&
      r.scriptId === job.scriptId &&
      carriesAnAttemptMark(r) &&
      !known.has(r.requestId),
  );
  const recordFor = (sending: string, matches: (r: RequestRecord) => boolean) =>
    latest(mine.filter((r) => r.attempt === sending && matches(r)));
  const attached: string[] = [];
  let changed = false;

  function settled<T extends { sending?: string; requestId?: string }>(
    item: T,
    label: string,
    matches: (r: RequestRecord) => boolean,
    wouldBeSentAgain: boolean,
    attach: (record: RequestRecord | undefined) => T,
  ): T {
    const sending = item.sending;
    if (!sending) return item;
    const record = recordFor(sending, matches);
    if (!record && wouldBeSentAgain && uncertain.has(sending)) return item;
    changed = true;
    const next = attach(record);
    if (next.requestId && next.requestId !== item.requestId) {
      attached.push(`${label} ← ${next.requestId}`);
    }
    return next;
  }

  const frames = job.frames.map((f) =>
    settled(
      f,
      f.id,
      (r) => r.purpose === "video-frame" && r.frame === f.id,
      frameWouldBeSentAgain(f),
      (record) => frameWith(job, f, record),
    ),
  );

  const shots = job.shots.map((s) =>
    settled(
      s,
      `shot ${s.index}`,
      (r) => r.purpose === "video-shot" && r.shot === s.index,
      shotWouldBeSentAgain(s),
      (record) => shotWith(s, record),
    ),
  );

  const sounds = job.sounds?.map((s) =>
    settled(
      s,
      `sound ${s.id}`,
      (r) => r.purpose === "video-sound" && r.sound === s.id,
      soundWouldBeSentAgain(s),
      (record) => soundWith(s, record),
    ),
  );

  const swapOf = (s: JobSegment): VoiceSwap | undefined =>
    s.swap &&
    settled(
      s.swap,
      `voice swap ${s.id}`,
      (r) => r.purpose === SWAP_PURPOSE && r.segment === s.id,
      swapWouldBeSentAgain(s.swap),
      (record) => swapWith(s.swap as VoiceSwap, record),
    );

  const segments = job.segments?.map((s): JobSegment => {
    const swap = swapOf(s);
    if (swap !== s.swap) return { ...s, swap };
    return settled(
      s,
      `speech ${s.id}`,
      (r) => r.purpose === (isRead(s) ? READ_PURPOSE : "video-speech") && r.segment === s.id,
      segmentWouldBeSentAgain(s),
      (record) => segmentWith(s, record),
    );
  });

  const voices = job.voices?.map((v) =>
    settled(
      v,
      `voice ${v.characterId}`,
      (r) => r.purpose === "character-voice" && r.voice === v.characterId,
      voiceWouldBeSentAgain(v),
      (record) => voiceWith(v, record),
    ),
  );

  return changed
    ? {
        job: {
          ...job,
          frames,
          shots,
          ...(sounds ? { sounds } : {}),
          ...(segments ? { segments } : {}),
          ...(voices ? { voices } : {}),
        },
        attached,
      }
    : { job, attached };
}
