import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { calculated } from "../../shared/cost/rates";
import type { JobSound, SoundSourceId } from "../../shared/sound";
import { soundUsd } from "../../shared/sound-models";
import { jobSoundSource, soundModelOf, type VideoJob } from "../../shared/video-job";
import {
  type Canceller,
  type CancelOutcome,
  type Fal,
  falCancel,
  falPoll,
  falSubmit,
} from "../fal";
import { falClient, providerMode } from "../providers";
import { asMp3, fixtureSound } from "./ffmpeg";
import { fixtureNetwork } from "./fixture-net";
import type { StepPoll } from "./steps";

export interface SoundMaker {
  submit: (job: VideoJob, sound: JobSound) => Promise<{ requestId: string; model: string }>;
  poll: (job: VideoJob, sound: JobSound) => Promise<StepPoll>;
  cancel: (job: VideoJob, sound: JobSound, cancel?: Canceller) => Promise<CancelOutcome>;
  download: (job: VideoJob, url: string, sound: JobSound, out: string) => Promise<void>;
}

const isFixture = () => providerMode() === "fixture";

let falPromise: Promise<Fal> | null = null;
function fal(): Promise<Fal> {
  falPromise ??= falClient().catch((error) => {
    falPromise = null;
    throw error;
  });
  return falPromise;
}

const FIXTURE_SOUND_MS = 2000;
const FIXTURE_FAILURES_EVERY_ATTEMPT = Number.POSITIVE_INFINITY;

export function fixtureSoundFailures(variable: string | undefined, id: string): number {
  for (const part of (variable ?? "").split(",")) {
    const match = /^(.+?)(?:x(\d+))?$/.exec(part.trim());
    if (match?.[1] === id) return match[2] ? Number(match[2]) : FIXTURE_FAILURES_EVERY_ATTEMPT;
  }
  return 0;
}

const readAudioUrl = (data: unknown) => {
  const audio = (data as { audio?: { url?: unknown } | { url?: unknown }[] } | null)?.audio;
  const first = Array.isArray(audio) ? audio[0] : audio;
  return typeof first?.url === "string" ? first.url : undefined;
};

async function fetchTo(url: string, out: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Đường dẫn tải không hợp lệ");
  const res = await fetch(parsed, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) {
    throw Object.assign(new Error(`Không tải được (${res.status})`), { status: res.status });
  }
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
}

const generatedEffects: SoundMaker = {
  async submit(job, sound) {
    const model = soundModelOf(job, sound);
    if (isFixture()) {
      fixtureNetwork();
      return { requestId: `fixture-${randomUUID()}`, model: model.id };
    }
    const requestId = await falSubmit(
      await fal(),
      model.endpoint,
      model.input({ text: sound.text, seconds: sound.seconds, loop: sound.loop }),
      {
        purpose: "video-sound",
        model: model.id,
        sessionId: job.sessionId,
        scriptId: job.scriptId,
        sound: sound.id,
        attempt: sound.sending,
      },
      "sound",
    );
    return { requestId, model: model.id };
  },
  async poll(job, sound) {
    const model = soundModelOf(job, sound);
    const usd = soundUsd(model, sound.seconds);
    if (isFixture()) {
      fixtureNetwork();
      const elapsed = Date.now() - Date.parse(sound.submittedAt ?? new Date().toISOString());
      if (elapsed < FIXTURE_SOUND_MS) return { state: "pending" };
      if (sound.attempts < fixtureSoundFailures(process.env.HYAN_FIXTURE_SOUND_FAIL, sound.id)) {
        return { state: "failed", message: "Lỗi giả lập" };
      }
      return { state: "done", url: `fixture:sound:${sound.role}`, cost: calculated(usd) };
    }
    const result = await falPoll<unknown>(await fal(), model.endpoint, sound.requestId as string, {
      purpose: "video-sound",
      model: model.id,
      cost: () => usd,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      sound: sound.id,
    });
    if (result.state === "pending") return { state: "pending" };
    if (result.state === "failed") return result;
    const url = readAudioUrl(result.data);
    if (!url) return { state: "failed", message: "Không nhận được âm thanh" };
    return { state: "done", url, cost: result.cost };
  },
  async cancel(job, sound, cancel = falCancel) {
    if (isFixture() || !sound.requestId) return "removed";
    return cancel(soundModelOf(job, sound).endpoint, sound.requestId);
  },
  async download(job, url, sound, out) {
    if (url.startsWith("fixture:sound:")) {
      fixtureNetwork();
      await fixtureSound(sound.role, sound.seconds, out);
      return;
    }
    if (soundModelOf(job, sound).givesMp3) {
      await fetchTo(url, out);
      return;
    }
    const raw = `${out}.download`;
    await fetchTo(url, raw);
    try {
      await asMp3(raw, out);
    } finally {
      await rm(raw, { force: true });
    }
  },
};

const MAKERS: Record<SoundSourceId, SoundMaker> = { "generated-effects": generatedEffects };

export const soundMaker = (job: Pick<VideoJob, "soundSource">): SoundMaker =>
  MAKERS[jobSoundSource(job).id as SoundSourceId];
