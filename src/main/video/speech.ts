import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { calculated, VOICE_SWAP_ENDPOINT, voiceSwapUsd } from "../../shared/cost/rates";
import { readMediaUrl } from "../../shared/live-plan";
import { OUTPUT_SIZE } from "../../shared/output-size";
import { estimatePartSec } from "../../shared/shot-plan";
import {
  endingBeforeTrailingQuiet,
  isRead,
  type JobSegment,
  SILENCE_MIN_SEC,
  type SpeechBounds,
  segmentPace,
  silenceThresholdDb,
  speakingSec,
  speechBounds,
  trailingQuietSec,
} from "../../shared/speech";
import {
  READ_PURPOSE,
  type Reader,
  readerModel,
  readingUsd,
  readWords,
} from "../../shared/speech-reading";
import { segmentAnchor, type VideoJob } from "../../shared/video-job";
import { speechSide, speechUsd, type VideoModel, videoModel } from "../../shared/video-models";
import {
  isVoiceModelId,
  madeVoiceReadingInput,
  uploadedVoiceReadingInput,
  type VoiceModelId,
  voiceModel,
} from "../../shared/voice-models";
import {
  clipHeldForTheSwap,
  clipSwapsVoice,
  SWAP_MODEL,
  SWAP_PURPOSE,
  type SwappingSegment,
  swapInput,
  swapSentSec,
} from "../../shared/voice-swap";
import {
  type Canceller,
  type CancelOutcome,
  type Fal,
  falCancel,
  falPoll,
  falSubmit,
} from "../fal";
import { uploadFile, uploadImages } from "../fal-upload";
import { falClient, providerMode } from "../providers";
import { samplePath } from "../voice-maker";
import {
  asMp3,
  fixtureReading,
  fixtureSpeechClip,
  frameRmsLevelsDb,
  heldTo,
  silenceLog,
  withNewSound,
} from "./ffmpeg";
import {
  FIXTURE_REFUSAL,
  fixtureNetwork,
  fixtureRefuses,
  fixtureTimesForShot,
} from "./fixture-net";
import type { StepPoll } from "./steps";

const isFixture = () => providerMode() === "fixture";
const fixtureVoice = () => join(app.getAppPath(), "resources/fixtures/video/dialogue.mp3");

let falPromise: Promise<Fal> | null = null;
function fal(): Promise<Fal> {
  falPromise ??= falClient().catch((error) => {
    falPromise = null;
    throw error;
  });
  return falPromise;
}

const SPEECH_READ_ONLY = "Thể loại này chỉ lồng tiếng, không tạo cảnh nói";

export async function submitSegment(input: {
  job: VideoJob;
  segment: JobSegment;
  model: VideoModel;
  seconds: number;
  stillPath: string;
  voicePath: string;
  prompt: string;
}): Promise<string> {
  const { job, segment, model, seconds } = input;
  if (job.speechReadOnly) throw new Error(SPEECH_READ_ONLY);
  if (isFixture()) {
    fixtureNetwork();
    return `fixture-${randomUUID()}`;
  }
  const client = await fal();
  const side = speechSide(model);
  const [[imageUrl], voiceUrl] = await Promise.all([
    uploadImages(client, [input.stillPath]),
    side.swapsVoice ? "" : uploadFile(client, input.voicePath, "audio/mpeg"),
  ]);
  const request = { prompt: input.prompt, imageUrl: imageUrl as string, seconds };
  const body = side.swapsVoice ? side.input(request) : side.input({ ...request, voiceUrl });
  return falSubmit(
    client,
    side.endpoint,
    body,
    {
      purpose: "video-speech",
      model: model.id,
      seconds,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
      attempt: segment.sending,
    },
    "clip",
  );
}

export async function submitReading(input: {
  job: VideoJob;
  segment: JobSegment;
  reader: Reader;
}): Promise<string> {
  const { job, segment, reader } = input;
  if (isFixture()) {
    fixtureNetwork();
    return `fixture-${randomUUID()}`;
  }
  const client = await fal();
  const words = readWords(segment);
  const model = readerModel(reader);
  const body =
    reader.kind === "made"
      ? madeVoiceReadingInput(reader.reading, words)
      : uploadedVoiceReadingInput(
          words,
          await uploadFile(client, samplePath(reader.sample), "audio/mpeg"),
        );
  return falSubmit(
    client,
    voiceModel(model).endpoint,
    body,
    {
      purpose: READ_PURPOSE,
      model,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
      attempt: segment.sending,
    },
    "clip",
  );
}

const readingModel = (segment: JobSegment): VoiceModelId | null =>
  isVoiceModelId(segment.model) ? segment.model : null;

const READER_UNKNOWN = "Không rõ mô hình lồng tiếng";

const FIXTURE_SPEECH_MS = 6000;
const FIXTURE_READING_MS = 3000;
const FIXTURE_READING = "fixture:reading";

function fixtureFailed(segment: JobSegment, elapsed: number, makingMs: number): boolean {
  const failures = fixtureTimesForShot("HYAN_FIXTURE_FAIL", segmentAnchor(segment) + 1);
  return segment.failures < failures && elapsed > makingMs * 0.6;
}

const elapsedSince = (segment: JobSegment) =>
  Date.now() - Date.parse(segment.submittedAt ?? new Date().toISOString());

type ReadResult = { audio?: { url?: string } };

async function pollReading(job: VideoJob, segment: JobSegment): Promise<StepPoll> {
  const model = readingModel(segment);
  if (!model) return { state: "failed", message: READER_UNKNOWN };
  const usd = readingUsd(model, segment);
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = elapsedSince(segment);
    if (fixtureFailed(segment, elapsed, FIXTURE_READING_MS)) {
      return { state: "failed", message: "Lỗi giả lập" };
    }
    if (fixtureRefuses(segment.text) && elapsed > FIXTURE_READING_MS * 0.6) {
      return { state: "failed", message: FIXTURE_REFUSAL };
    }
    if (elapsed < FIXTURE_READING_MS) return { state: "pending" };
    return { state: "done", url: FIXTURE_READING, cost: calculated(usd) };
  }
  const result = await falPoll<ReadResult>(
    await fal(),
    voiceModel(model).endpoint,
    segment.requestId as string,
    {
      purpose: READ_PURPOSE,
      model,
      cost: () => usd,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
    },
  );
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = result.data.audio?.url;
  if (!url) return { state: "failed", message: "Không nhận được giọng nói" };
  return { state: "done", url, cost: result.cost };
}

export async function pollSegment(job: VideoJob, segment: JobSegment): Promise<StepPoll> {
  if (isRead(segment)) return pollReading(job, segment);
  const model = videoModel(segment.model);
  const usd = speechUsd(model, segment.seconds ?? 0);
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = elapsedSince(segment);
    if (fixtureFailed(segment, elapsed, FIXTURE_SPEECH_MS)) {
      return { state: "failed", message: "Lỗi giả lập" };
    }
    if (
      !clipSwapsVoice(segment) &&
      fixtureRefuses(segment.text) &&
      elapsed > FIXTURE_SPEECH_MS * 0.6
    ) {
      return { state: "failed", message: FIXTURE_REFUSAL };
    }
    if (elapsed < FIXTURE_SPEECH_MS) return { state: "pending" };
    return { state: "done", url: "fixture:speech", cost: calculated(usd) };
  }
  const result = await falPoll<unknown>(
    await fal(),
    speechSide(model).endpoint,
    segment.requestId as string,
    {
      purpose: "video-speech",
      model: model.id,
      cost: () => usd,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
    },
  );
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = readMediaUrl(result.data, "video");
  if (!url) return { state: "failed", message: "Không nhận được video" };
  return { state: "done", url, cost: result.cost };
}

export async function cancelSegment(
  segment: JobSegment,
  cancel: Canceller = falCancel,
): Promise<CancelOutcome> {
  if (isFixture() || !segment.requestId) return "removed";
  if (!isRead(segment)) {
    return cancel(speechSide(videoModel(segment.model)).endpoint, segment.requestId);
  }
  const model = readingModel(segment);
  return model ? cancel(voiceModel(model).endpoint, segment.requestId) : "unknown";
}

const FIXTURE_SPEECH_STARTS_SEC = 0.4;

function fixtureSpeech(segment: JobSegment, seconds: number): SpeechBounds {
  const cutOff =
    (segment.cutOffs ?? 0) < fixtureTimesForShot("HYAN_FIXTURE_CUTOFF", segmentAnchor(segment) + 1);
  const end = FIXTURE_SPEECH_STARTS_SEC + speakingSec(segment);
  return { start: FIXTURE_SPEECH_STARTS_SEC, end: cutOff ? seconds : Math.min(end, seconds) };
}

export async function downloadSegment(input: {
  url: string;
  job: VideoJob;
  segment: JobSegment;
  stillPath: string;
  out: string;
}): Promise<void> {
  const { url, segment } = input;
  if (url === "fixture:speech") {
    fixtureNetwork();
    const seconds = (segment.seconds ?? 0) + (videoModel(segment.model).runsLongerSec ?? 0);
    await fixtureSpeechClip({
      still: input.stillPath,
      voice: fixtureVoice(),
      seconds,
      speech: fixtureSpeech(segment, seconds),
      out: input.out,
      size: OUTPUT_SIZE,
    });
    return;
  }
  await fetchTo(url, input.out);
}

async function fetchTo(url: string, out: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Đường dẫn tải không hợp lệ");
  const res = await fetch(parsed, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) {
    throw Object.assign(new Error(`Không tải được (${res.status})`), { status: res.status });
  }
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
}

const FIXTURE_READING_LEAD_SEC = 0.15;
const FIXTURE_READING_TAIL_SEC = 0.35;

export async function downloadReading(input: {
  url: string;
  segment: JobSegment;
  out: string;
}): Promise<void> {
  const { url, segment, out } = input;
  if (url === FIXTURE_READING) {
    fixtureNetwork();
    const silent =
      segment.failures < fixtureTimesForShot("HYAN_FIXTURE_SILENT", segmentAnchor(segment) + 1);
    await fixtureReading({
      voice: fixtureVoice(),
      leadSec: FIXTURE_READING_LEAD_SEC,
      speechSec: estimatePartSec(readWords(segment), segmentPace(segment)),
      tailSec: FIXTURE_READING_TAIL_SEC,
      silent,
      out,
    });
    return;
  }
  const download = `${out}.${randomUUID()}.download`;
  try {
    await fetchTo(url, download);
    await asMp3(download, out);
  } finally {
    await rm(download, { force: true });
  }
}

export async function heardSpeech(clipPath: string, clipSec: number): Promise<SpeechBounds | null> {
  const levels = await frameRmsLevelsDb(clipPath);
  const threshold = silenceThresholdDb(levels);
  const bounds = speechBounds(await silenceLog(clipPath, threshold, SILENCE_MIN_SEC), clipSec);
  if (!bounds) return null;
  return endingBeforeTrailingQuiet(bounds, trailingQuietSec(levels, threshold, clipSec), clipSec);
}

async function uploadClipForTheSwap(
  client: Fal,
  clipPath: string,
  clipSec: number,
): Promise<string> {
  if (!clipHeldForTheSwap(clipSec)) return uploadFile(client, clipPath, "video/mp4");
  const held = `${clipPath}.${randomUUID()}.held.mp4`;
  try {
    await heldTo(clipPath, swapSentSec(clipSec), held);
    return await uploadFile(client, held, "video/mp4");
  } finally {
    await rm(held, { force: true });
  }
}

export async function submitSwap(input: {
  job: VideoJob;
  segment: SwappingSegment;
  clipPath: string;
  samplePath: string;
  sampleSec: number;
  prompt: string;
}): Promise<string> {
  const { job, segment } = input;
  if (isFixture()) {
    fixtureNetwork();
    return `fixture-${randomUUID()}`;
  }
  const client = await fal();
  const [videoUrl, sampleUrl] = await Promise.all([
    uploadClipForTheSwap(client, input.clipPath, segment.swap.own.clipSec),
    uploadFile(client, input.samplePath, "audio/mpeg"),
  ]);
  return falSubmit(
    client,
    VOICE_SWAP_ENDPOINT,
    swapInput(videoUrl, sampleUrl, input.prompt),
    {
      purpose: SWAP_PURPOSE,
      model: SWAP_MODEL.id,
      sampleSec: input.sampleSec,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
      attempt: segment.swap.sending,
    },
    "clip",
  );
}

const FIXTURE_SWAP_MS = 3000;
const FIXTURE_SWAP = "fixture:swap";

const swapUsdOf = (segment: SwappingSegment) =>
  voiceSwapUsd({
    clip: swapSentSec(segment.swap.own.clipSec),
    sample: segment.swap.sampleSec ?? 0,
    result: swapSentSec(segment.swap.own.clipSec),
  });

export async function pollSwap(job: VideoJob, segment: SwappingSegment): Promise<StepPoll> {
  const usd = swapUsdOf(segment);
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = Date.now() - Date.parse(segment.swap.submittedAt ?? new Date().toISOString());
    const failures = fixtureTimesForShot("HYAN_FIXTURE_SWAP_FAIL", segmentAnchor(segment) + 1);
    if (segment.swap.failures < failures && elapsed > FIXTURE_SWAP_MS * 0.6) {
      return { state: "failed", message: "Lỗi giả lập" };
    }
    if (fixtureRefuses(segment.text) && elapsed > FIXTURE_SWAP_MS * 0.6) {
      return { state: "failed", message: FIXTURE_REFUSAL };
    }
    if (elapsed < FIXTURE_SWAP_MS) return { state: "pending" };
    return { state: "done", url: FIXTURE_SWAP, cost: calculated(usd) };
  }
  const result = await falPoll<ReadResult>(
    await fal(),
    VOICE_SWAP_ENDPOINT,
    segment.swap.requestId as string,
    {
      purpose: SWAP_PURPOSE,
      model: SWAP_MODEL.id,
      cost: () => usd,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      segment: segment.id,
    },
  );
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = result.data.audio?.url;
  if (!url) return { state: "failed", message: "Không nhận được giọng nói" };
  return { state: "done", url, cost: result.cost };
}

export async function cancelSwap(
  segment: SwappingSegment,
  cancel: Canceller = falCancel,
): Promise<CancelOutcome> {
  if (isFixture() || !segment.swap.requestId) return "removed";
  return cancel(VOICE_SWAP_ENDPOINT, segment.swap.requestId);
}

const FIXTURE_SWAP_RUNS_LATE_SEC = 2;
const FIXTURE_SWAP_TAIL_SEC = 0.3;

async function fixtureSwap(segment: SwappingSegment, out: string): Promise<void> {
  fixtureNetwork();
  const { own } = segment.swap;
  const lateTimes = fixtureTimesForShot("HYAN_FIXTURE_SWAP_LATE", segmentAnchor(segment) + 1);
  const late = (segment.swap.lipsRedone ? 1 : 0) < lateTimes;
  await fixtureReading({
    voice: fixtureVoice(),
    leadSec: own.speech.start,
    speechSec: own.speech.end - own.speech.start + (late ? FIXTURE_SWAP_RUNS_LATE_SEC : 0),
    tailSec: Math.max(FIXTURE_SWAP_TAIL_SEC, own.clipSec - own.speech.end),
    silent: false,
    out,
  });
}

export async function downloadSwap(input: {
  url: string;
  segment: SwappingSegment;
  clipPath: string;
  out: string;
}): Promise<void> {
  const { url, segment, out } = input;
  const sound = `${out}.${randomUUID()}.mp3`;
  try {
    if (url === FIXTURE_SWAP) await fixtureSwap(segment, sound);
    else await fetchTo(url, sound);
    await withNewSound({
      video: input.clipPath,
      sound,
      seconds: segment.swap.own.clipSec,
      out,
    });
  } finally {
    await rm(sound, { force: true });
  }
}
