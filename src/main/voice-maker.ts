import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { calculated, type ResultCost, VOICE_SAMPLE_USD } from "../shared/cost/rates";
import type { VoiceTake } from "../shared/ipc";
import type { VideoJob } from "../shared/video-job";
import {
  automaticVoiceAsk,
  DEFAULT_VOICE_MODEL,
  type VoiceAsk,
  type VoicePlan,
  voiceModel,
  voicePlan,
  voiceSampleUsd,
} from "../shared/voice-models";
import { VOICE_PREVIEW_TEXT } from "../shared/voice-request";
import { characterTraitsOf, type JobVoice, type VoiceChoice } from "../shared/voice-step";
import { cleanVoiceText, type VoiceTraits } from "../shared/voices";
import {
  type Canceller,
  type CancelOutcome,
  downloadPaid,
  type Fal,
  falCancel,
  falPoll,
  falSubmit,
  ResultRejected,
} from "./fal";
import { orderIdentity, orderPaid } from "./paid-order";
import { voicesDir } from "./paths";
import { falClient, providerMode } from "./providers";
import { childPath } from "./safe-path";
import { probeSeconds, voiceSample } from "./video/ffmpeg";
import { fixtureNetwork } from "./video/fixture-net";
import type { StepPoll } from "./video/steps";

const PURPOSE = "character-voice";

export const SHORTEST_SAMPLE_SEC = 2;
const FIXTURE_VOICE_MS = 4000;

const isFixture = () => providerMode() === "fixture";
const fixtureSource = () => join(app.getAppPath(), "resources/fixtures/video/dialogue.mp3");

type Result = { audio?: { url?: string } };

const fileOf = (plan: VoicePlan) =>
  `${createHash("sha256").update(plan.identity).digest("hex")}.mp3`;

const fileOfItsOwn = (plan: VoicePlan) =>
  `${createHash("sha256").update(`${plan.identity}\n${randomUUID()}`).digest("hex")}.mp3`;

const automaticPlan = (text: string, character: VoiceTraits) =>
  voicePlan(automaticVoiceAsk(text, character));

const ENDPOINT = voiceModel(DEFAULT_VOICE_MODEL).endpoint;

export const sampleFile = (text: string, character: VoiceTraits) =>
  fileOf(automaticPlan(text, character));

export const samplePath = (file: string) => childPath(voicesDir(), file);

export async function sampleVersion(file: string): Promise<number | null> {
  const info = await stat(samplePath(file)).catch(() => null);
  return info?.isFile() ? Math.trunc(info.mtimeMs) : null;
}

export async function sampleExists(file: string): Promise<boolean> {
  return (await sampleVersion(file)) !== null;
}

export async function voiceChoice(
  characterId: string,
  text: string,
  character: VoiceTraits,
): Promise<VoiceChoice> {
  const plan = automaticPlan(text, character);
  const file = fileOf(plan);
  return {
    characterId,
    text,
    character,
    file,
    ready: await sampleExists(file),
    model: DEFAULT_VOICE_MODEL,
    preset: plan.preset,
  };
}

let falPromise: Promise<Fal> | null = null;
function fal(): Promise<Fal> {
  falPromise ??= falClient().catch((error) => {
    falPromise = null;
    throw error;
  });
  return falPromise;
}

async function keep(source: string, file: string): Promise<void> {
  await mkdir(voicesDir(), { recursive: true });
  const tmp = samplePath(`${file}.${randomUUID()}.tmp.mp3`);
  try {
    await voiceSample(source, tmp);
    if ((await probeSeconds(tmp)) < SHORTEST_SAMPLE_SEC) {
      throw new ResultRejected("Giọng tạo ra quá ngắn", 200);
    }
    await rename(tmp, samplePath(file));
  } finally {
    await rm(tmp, { force: true });
  }
}

async function keepDownload(url: string, file: string): Promise<void> {
  if (url === "fixture:voice") {
    fixtureNetwork();
    await keep(fixtureSource(), file);
    return;
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new ResultRejected("Đường dẫn tải không hợp lệ", 200);
  const res = await fetch(parsed, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) {
    throw Object.assign(new Error(`Không tải được (${res.status})`), { status: res.status });
  }
  await mkdir(voicesDir(), { recursive: true });
  const download = samplePath(`${file}.${randomUUID()}.download`);
  try {
    await writeFile(download, Buffer.from(await res.arrayBuffer()));
    await keep(download, file);
  } finally {
    await rm(download, { force: true });
  }
}

const making = new Map<string, Promise<ResultCost>>();

async function makeNow(plan: VoicePlan, file: string): Promise<ResultCost> {
  const usd = voiceSampleUsd(plan.model.id, plan.spoken);
  if (isFixture()) {
    await new Promise((resolve) => setTimeout(resolve, FIXTURE_VOICE_MS));
    await keepDownload("fixture:voice", file);
    return calculated(usd);
  }
  return orderPaid<Result, ResultCost>(
    await fal(),
    {
      identity: orderIdentity(PURPOSE, plan.identity),
      kind: "voice",
      request: async () => ({ endpoint: plan.model.endpoint, input: plan.input }),
      log: {
        purpose: PURPOSE,
        cost: () => usd,
        costIsEstimate: true,
        voiceModel: plan.model.id,
      },
    },
    async ({ data, cost }) => {
      const url = data.audio?.url;
      if (!url) throw new ResultRejected("Không nhận được giọng nói", 200);
      await downloadPaid(() => keepDownload(url, file));
      return cost;
    },
  );
}

function makeOnce(plan: VoicePlan, file: string): Promise<ResultCost> {
  const running = making.get(file);
  if (running) return running;
  const run = makeNow(plan, file).finally(() => making.delete(file));
  making.set(file, run);
  return run;
}

const nowIso = () => new Date().toISOString();

function madeTake(plan: VoicePlan, ask: VoiceAsk, file: string, at: string): VoiceTake {
  return {
    file,
    source: "made",
    model: plan.model.id,
    preset: plan.preset,
    variant: ask.variant,
    text: plan.text,
    ...(plan.spoken === VOICE_PREVIEW_TEXT ? {} : { spoken: plan.spoken }),
    at,
  };
}

const takesInFlight = new Map<string, Promise<VoiceTake>>();

export function makeTake(ask: VoiceAsk): Promise<VoiceTake> {
  if (!cleanVoiceText(ask.text)) return Promise.reject(new Error("Chưa có mô tả giọng"));
  const plan = voicePlan(ask);
  const running = takesInFlight.get(plan.identity);
  if (running) return running;
  const take = makeNewTake(plan, ask).finally(() => takesInFlight.delete(plan.identity));
  takesInFlight.set(plan.identity, take);
  return take;
}

async function makeNewTake(plan: VoicePlan, ask: VoiceAsk): Promise<VoiceTake> {
  const file = fileOfItsOwn(plan);
  const cost = await makeOnce(plan, file);
  return {
    ...madeTake(plan, ask, file, nowIso()),
    costUsd: cost.usd,
    ...(cost.billed ? { costBilled: true } : {}),
  };
}

export async function automaticTake(
  text: string,
  character: VoiceTraits,
): Promise<VoiceTake | null> {
  if (!cleanVoiceText(text)) return null;
  const ask = automaticVoiceAsk(text, character);
  const plan = voicePlan(ask);
  const file = fileOf(plan);
  const info = await stat(samplePath(file)).catch(() => null);
  if (!info?.isFile()) return null;
  return madeTake(plan, ask, file, info.mtime.toISOString());
}

export async function submitVoice(job: VideoJob, voice: JobVoice): Promise<string> {
  if (isFixture()) {
    fixtureNetwork();
    return `fixture-${randomUUID()}`;
  }
  return falSubmit(
    await fal(),
    ENDPOINT,
    automaticPlan(voice.text, characterTraitsOf(voice)).input,
    {
      purpose: PURPOSE,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      voice: voice.characterId,
      attempt: voice.sending,
    },
    "voice",
  );
}

export async function pollVoice(job: VideoJob, voice: JobVoice): Promise<StepPoll> {
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = Date.now() - Date.parse(voice.submittedAt ?? new Date().toISOString());
    if (elapsed < FIXTURE_VOICE_MS) return { state: "pending" };
    return { state: "done", url: "fixture:voice", cost: calculated(VOICE_SAMPLE_USD) };
  }
  const result = await falPoll<Result>(await fal(), ENDPOINT, voice.requestId as string, {
    purpose: PURPOSE,
    cost: () => VOICE_SAMPLE_USD,
    sessionId: job.sessionId,
    scriptId: job.scriptId,
    voice: voice.characterId,
  });
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = result.data.audio?.url;
  if (!url) return { state: "failed", message: "Không nhận được giọng nói" };
  return { state: "done", url, cost: result.cost };
}

export async function cancelVoice(
  voice: JobVoice,
  cancel: Canceller = falCancel,
): Promise<CancelOutcome> {
  if (isFixture() || !voice.requestId) return "removed";
  return cancel(ENDPOINT, voice.requestId);
}

export const downloadVoice = (url: string, voice: JobVoice) => keepDownload(url, voice.file);
