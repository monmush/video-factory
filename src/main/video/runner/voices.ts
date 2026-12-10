import { VOICE_SAMPLE_USD } from "../../../shared/cost/rates";
import { voiceStep } from "../../../shared/cost/voice-cost";
import type { Asset } from "../../../shared/ipc";
import { isNetworkError, providerBusy } from "../../../shared/net-error";
import { timedOutMessage } from "../../../shared/request-deadline";
import { sharedVoice } from "../../../shared/shared-material";
import {
  actionKey,
  stepReportedFailure,
  stepThrew,
  type VideoJob,
  withVoicesChosen,
  withVoicesKept,
} from "../../../shared/video-job";
import {
  type JobVoice,
  type VoiceChoice,
  voiceMade,
  voiceOf,
  voicesNeeded,
  voicesToRecord,
  voiceToSend,
} from "../../../shared/voice-step";
import { pinnedVoiceChoice } from "../../../shared/voice-takes";
import {
  characterVoice,
  characterVoiceTraits,
  defaultVoiceText,
  guessVoiceTraits,
} from "../../../shared/voices";
import {
  cancelVoice,
  downloadVoice,
  pollVoice,
  sampleExists,
  submitVoice,
  voiceChoice,
} from "../../voice-maker";
import { assertFfmpegBeforeAnyPaidStep } from "../ffmpeg";
import { ensureLoaded } from "./loading";
import {
  afterTheDeadline,
  charged,
  chargedIfStillBilled,
  heldByAnEarlierSend,
  keepSentId,
  keptResultFailed,
  markSending,
  offline,
  online,
  pollAnswer,
  sentAgainAfterBusyAnswer,
  uncertainSubmission,
} from "./plumbing";
import { heldForAnotherVideo } from "./slots";
import { actionsHeldUntil, assets, jobs, nowIso } from "./state";
import { update } from "./store";

const UNKNOWN_CHARACTER_VOICE = defaultVoiceText(characterVoiceTraits("", ""));

async function characterVoiceChoice(character: Asset, all: readonly Asset[]): Promise<VoiceChoice> {
  const text = characterVoice(character, all);
  const traits = guessVoiceTraits(character.name, character.description);
  const pinned = pinnedVoiceChoice(character, text, traits);
  if (pinned && (await sampleExists(pinned.file))) return pinned;
  return voiceChoice(character.id, text, traits);
}

export async function voiceChoicesOf(job: VideoJob, all: readonly Asset[]): Promise<VoiceChoice[]> {
  return Promise.all(
    voicesNeeded(job).map((id) => {
      const character = all.find((a) => a.id === id && a.kind === "character");
      return character
        ? characterVoiceChoice(character, all)
        : voiceChoice(id, UNKNOWN_CHARACTER_VOICE, {});
    }),
  );
}

export async function followVoicesOf(key: string, all: readonly Asset[]): Promise<void> {
  const job = jobs.get(key);
  if (!job || job.voicesKept || job.dubbed || !voicesNeeded(job).length) return;
  const choices = await voiceChoicesOf(job, all);
  if (withVoicesChosen(job, choices) === job) return;
  await update(key, (j) => withVoicesChosen(j, choices));
}

export async function followVoices(): Promise<void> {
  await ensureLoaded();
  const all = await assets();
  for (const key of [...jobs.keys()]) await followVoicesOf(key, all);
}

export async function runVoices(key: string, job: VideoJob) {
  if (!voicesToRecord(job) || job.status !== "running") return;
  const choices = await voiceChoicesOf(job, await assets());
  await update(key, (j) => (voicesToRecord(j) ? withVoicesKept(j, choices) : j));
}

const patchVoiceOf = (key: string, id: string, change: (v: JobVoice) => JobVoice) =>
  update(key, (j) => ({
    ...j,
    voices: j.voices?.map((v) => (v.characterId === id ? change(v) : v)),
  }));

const voiceBusyKey = (key: string, id: string) =>
  `${key}|${actionKey({ kind: "submit-voice", voice: id })}`;

const voiceFromAnotherVideo = (key: string, job: VideoJob, voice: JobVoice) =>
  heldForAnotherVideo(
    voiceBusyKey(key, voice.characterId),
    sharedVoice(job, voice, [...jobs.values()]),
    `${job.scriptId}: voice of ${voice.characterId}`,
  );

export async function runSubmitVoice(key: string, job: VideoJob, id: string) {
  const voice = voiceOf(job, id);
  if (!voice || !voiceToSend(voice) || jobs.get(key)?.status !== "running") return;
  if (await heldByAnEarlierSend(key, { voice: id })) return;
  try {
    if (await sampleExists(voice.file)) {
      actionsHeldUntil.delete(voiceBusyKey(key, id));
      await patchVoiceOf(key, id, voiceMade);
      return;
    }
    if (voiceFromAnotherVideo(key, job, voice)) return;
    await assertFfmpegBeforeAnyPaidStep();
    const sending = await markSending(key, { voice: id });
    const marked = sending && voiceOf(sending, id);
    if (!marked) return;
    const requestId = await submitVoice(job, marked);
    const stored = await keepSentId({ voice: id }, () =>
      patchVoiceOf(key, id, (v) => ({
        ...v,
        requestId,
        submittedAt: nowIso(),
        sending: undefined,
      })),
    );
    if (stored) await online(key);
  } catch (error) {
    if (await uncertainSubmission(key, { voice: id }, error)) return;
    if (isNetworkError(error) && !providerBusy(error)) await offline(key, error);
    else await update(key, (j) => stepThrew(j, { voice: id }, error, Date.now()));
  }
}

export async function runPollVoice(key: string, job: VideoJob, id: string) {
  const voice = voiceOf(job, id);
  if (!voice?.requestId || voice.ready) return;
  let url = voice.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { voice: id }, "voice", voice, () =>
      pollVoice(job, voice),
    );
    if (!result) return;
    const outcome = await afterTheDeadline(key, { voice: id }, "voice", voice, result.state, () =>
      cancelVoice(voice),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        stepReportedFailure(
          chargedIfStillBilled(
            outcome,
            j,
            "voice",
            voiceStep(id),
            VOICE_SAMPLE_USD,
            voice.requestId,
          ),
          { voice: id },
          timedOutMessage("voice"),
        ),
      );
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      if (await sentAgainAfterBusyAnswer(key, { voice: id }, voice.requestId, result)) return;
      await update(key, (j) => stepReportedFailure(j, { voice: id }, result.message));
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, "voice", voiceStep(id), cost, voice.requestId),
      voices: j.voices?.map((v) =>
        v.characterId === id
          ? { ...v, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed }
          : v,
      ),
    }));
  }
  try {
    await downloadVoice(url, voice);
    await online(key);
  } catch (error) {
    await keptResultFailed(key, { voice: id }, voice.requestId, error);
    return;
  }
  await patchVoiceOf(key, id, voiceMade);
  void followVoices().catch((error) => console.error("[video] could not follow voices", error));
}
