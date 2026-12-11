import { rename } from "node:fs/promises";
import { join } from "node:path";
import { rejectSegmentClip, swapHeard } from "../../../shared/clip-check";
import { heardWithinCeiling, redoFits } from "../../../shared/cost/ceiling";
import { segmentChargeKind, segmentStep } from "../../../shared/cost/speech-cost";
import { swapEstimateUsd, swapStep } from "../../../shared/cost/swap-cost";
import {
  type MishapKind,
  mishapOfError,
  NO_MODEL_TAKES_IT,
  NO_SPEECH_HEARD,
  TOO_LONG_TO_SAY,
} from "../../../shared/mishaps";
import {
  segmentEstimateUsd,
  segmentPrompt,
  segmentSwapPrompt,
  speechAttempt,
  withModelsPassedOver,
} from "../../../shared/model-requests";
import { isNetworkError, providerBusy } from "../../../shared/net-error";
import { refusesSending } from "../../../shared/refused-words";
import { isRead, type JobSegment, speechCutOff, wantedSec } from "../../../shared/speech";
import { readerModel, readerOf } from "../../../shared/speech-reading";
import {
  jobPhase,
  refusedWordsHeldBack,
  revFile,
  segmentAnchor,
  segmentHeard,
  speechChoice,
  stepReportedFailure,
  stepThrew,
  type VideoJob,
  withTriedModel,
} from "../../../shared/video-job";
import { speechAskedSec, speechModelToTry, videoModel } from "../../../shared/video-models";
import { voiceOf } from "../../../shared/voice-step";
import {
  SWAP_MODEL,
  type SwappingSegment,
  swapping,
  type VoiceSwap,
} from "../../../shared/voice-swap";
import { samplePath } from "../../voice-maker";
import { clipAddedLettering } from "../clip-check";
import { assertFfmpegBeforeAnyPaidStep, probeSeconds } from "../ffmpeg";
import {
  cancelSegment,
  cancelSwap,
  downloadReading,
  downloadSegment,
  downloadSwap,
  heardSpeech,
  pollSegment,
  pollSwap,
  submitReading,
  submitSegment,
  submitSwap,
} from "../speech";
import {
  afterTheDeadline,
  charged,
  chargedIfStillBilled,
  endedPastTheDeadline,
  heldByAnEarlierSend,
  keepSentId,
  keptModels,
  keptResultFailed,
  markSending,
  offline,
  online,
  pollAnswer,
  sentAgainAfterBusyAnswer,
  uncertainSubmission,
  voiceSampleFor,
} from "./plumbing";
import { underwayOf } from "./slots";
import { clipRatesNow, jobDir, jobs, nowIso } from "./state";
import { measuredSince, update } from "./store";

function withSegmentModelsPassedOver(
  job: VideoJob,
  id: string,
  models: readonly string[],
  why: MishapKind,
) {
  return {
    ...job,
    segments: job.segments?.map((s) =>
      s.id === id ? withModelsPassedOver(s, models, why, nowIso()) : s,
    ),
  };
}

const patchSegmentOf = (key: string, id: string) => (patch: Partial<JobSegment>) =>
  update(key, (j) => ({
    ...j,
    segments: j.segments?.map((s) => (s.id === id ? { ...s, ...patch } : s)),
  }));

export async function runSubmitSegment(key: string, initial: VideoJob, id: string) {
  const job = initial.modelsKept ? initial : await keptModels(key);
  if (!job) return;
  const segment = job.segments?.find((s) => s.id === id);
  if (segment && isRead(segment)) {
    await runSubmitReading(key, job, segment);
    return;
  }
  const frame = job.frames.find((f) => f.id === segment?.frame);
  if (segment?.state !== "queued" || segment.requestId || !frame?.file) return;
  if (jobs.get(key)?.status !== "running") return;
  if (await heldByAnEarlierSend(key, { segment: id })) return;
  let tried: string | undefined;
  try {
    await assertFfmpegBeforeAnyPaidStep();
    const voice = voiceOf(job, segment.characterId);
    if (!voice?.ready) return;
    const { model, longPrompt } = speechAttempt(job, segment);
    if (longPrompt.length) {
      await update(key, (j) => withSegmentModelsPassedOver(j, id, longPrompt, "long-prompt"));
      return;
    }
    const seconds = model ? speechAskedSec(model, wantedSec(segment)) : null;
    if (!model || !seconds) {
      const tooLong = speechModelToTry(speechChoice(job, segment), [], wantedSec(segment)) === null;
      await update(key, (j) =>
        stepReportedFailure(j, { segment: id }, tooLong ? TOO_LONG_TO_SAY : NO_MODEL_TAKES_IT),
      );
      return;
    }
    if (refusesSending(segment.refused, "segment", model.id, segment.text)) {
      await update(key, (j) => refusedWordsHeldBack(j, { segment: id }));
      return;
    }
    const voicePath = await voiceSampleFor(job, model, samplePath(voice.file));
    if (!voicePath) {
      await update(key, (j) => withSegmentModelsPassedOver(j, id, [model.id], "voice-short"));
      return;
    }
    const prompt = segmentPrompt(job, segment, model);
    const sending = await markSending(key, { segment: id });
    const marked = sending?.segments?.find((s) => s.id === id);
    if (!sending || !marked) return;
    if (sending.status !== "running" || marked.state !== "queued") {
      await patchSegmentOf(key, id)({ sending: undefined });
      return;
    }
    tried = model.id;
    const requestId = await submitSegment({
      job,
      segment: marked,
      model,
      seconds,
      stillPath: join(jobDir(job), frame.file),
      voicePath,
      prompt,
    });
    const stored = await keepSentId({ segment: id }, () =>
      patchSegmentOf(
        key,
        id,
      )({
        state: "rendering",
        model: model.id,
        seconds,
        requestId,
        submittedAt: nowIso(),
        sending: undefined,
      }),
    );
    if (stored) await online(key);
  } catch (error) {
    await segmentSubmitThrew(key, id, tried, error);
  }
}

async function segmentSubmitThrew(
  key: string,
  id: string,
  tried: string | undefined,
  error: unknown,
) {
  if (await uncertainSubmission(key, { segment: id }, error)) return;
  if (isNetworkError(error) && !providerBusy(error)) await offline(key, error);
  else {
    const refusedWith = mishapOfError(error) === "refused" ? tried : undefined;
    await update(key, (j) =>
      stepThrew(
        refusedWith ? withTriedModel(j, id, refusedWith) : j,
        { segment: id },
        error,
        Date.now(),
      ),
    );
  }
}

async function runSubmitReading(key: string, job: VideoJob, segment: JobSegment) {
  const id = segment.id;
  if (segment.state !== "queued" || segment.requestId) return;
  if (jobs.get(key)?.status !== "running") return;
  if (await heldByAnEarlierSend(key, { segment: id })) return;
  let tried: string | undefined;
  try {
    await assertFfmpegBeforeAnyPaidStep();
    const reader = readerOf(voiceOf(job, segment.characterId));
    if (!reader) {
      await update(key, (j) => stepReportedFailure(j, { segment: id }, NO_MODEL_TAKES_IT));
      return;
    }
    if (refusesSending(segment.refused, "segment", readerModel(reader), segment.text)) {
      await update(key, (j) => refusedWordsHeldBack(j, { segment: id }));
      return;
    }
    const sending = await markSending(key, { segment: id });
    const marked = sending?.segments?.find((s) => s.id === id);
    if (!sending || !marked) return;
    if (sending.status !== "running" || marked.state !== "queued") {
      await patchSegmentOf(key, id)({ sending: undefined });
      return;
    }
    tried = readerModel(reader);
    const requestId = await submitReading({ job, segment: marked, reader });
    const stored = await keepSentId({ segment: id }, () =>
      patchSegmentOf(
        key,
        id,
      )({
        state: "rendering",
        model: readerModel(reader),
        requestId,
        submittedAt: nowIso(),
        sending: undefined,
      }),
    );
    if (stored) await online(key);
  } catch (error) {
    await segmentSubmitThrew(key, id, tried, error);
  }
}

async function keepReading(
  key: string,
  job: VideoJob,
  segment: JobSegment,
  paid: { requestId: string; url: string },
) {
  const { requestId, url } = paid;
  const id = segment.id;
  const dir = jobDir(job);
  const clip = revFile(job, `speech-${id}`, "mp3");
  let clipSec: number;
  let speech: Awaited<ReturnType<typeof heardSpeech>>;
  try {
    await downloadReading({ url, segment, out: join(dir, clip) });
    await online(key);
    clipSec = await probeSeconds(join(dir, clip));
    speech = await heardSpeech(join(dir, clip), clipSec);
  } catch (error) {
    await keptResultFailed(key, { segment: id }, requestId, error);
    return;
  }
  if (!speech) {
    await update(key, (j) => stepReportedFailure(j, { segment: id }, NO_SPEECH_HEARD));
    return;
  }
  const heard = { clip, clipSec, speech, cutOff: false };
  await update(key, (j) => {
    const next = segmentHeard(j, id, url, heard);
    return jobPhase(next) === "voice" ? { ...next, phaseStartedAt: nowIso() } : next;
  });
}

export async function runPollSegment(key: string, job: VideoJob, id: string) {
  const segment = job.segments?.find((s) => s.id === id);
  if (!segment?.requestId) return;
  const dir = jobDir(job);
  let url = segment.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { segment: id }, "clip", segment, () =>
      pollSegment(job, segment, clipRatesNow()),
    );
    if (!result) return;
    const outcome = await afterTheDeadline(
      key,
      { segment: id },
      "clip",
      segment,
      result.state,
      () => cancelSegment(segment),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        endedPastTheDeadline(
          outcome,
          chargedIfStillBilled(
            outcome,
            j,
            segmentChargeKind(segment),
            segmentStep(id),
            segmentEstimateUsd(j, segment, clipRatesNow()),
            segment.requestId,
          ),
          { segment: id },
        ),
      );
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      if (await sentAgainAfterBusyAnswer(key, { segment: id }, segment.requestId, result)) return;
      await update(key, (j) => stepReportedFailure(j, { segment: id }, result.message));
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, segmentChargeKind(segment), segmentStep(id), cost, segment.requestId),
      segments: j.segments?.map((s) =>
        s.id === id ? { ...s, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed } : s,
      ),
    }));
    if (!isRead(segment)) measuredSince("shot", Date.parse(segment.submittedAt ?? ""));
  }
  if (isRead(segment)) {
    await keepReading(key, job, segment, { requestId: segment.requestId, url });
    return;
  }
  const frame = job.frames.find((f) => f.id === segment.frame);
  const clip = revFile(job, `speech-${id}`, "mp4");
  const attempt = (segment.rejectedClips ?? 0) + (segment.cutOffs ?? 0) + 1;
  let clipSec: number;
  try {
    if (!frame?.file) throw new Error("Thiếu khung hình");
    await downloadSegment({
      url,
      job,
      segment,
      stillPath: join(dir, frame.file),
      out: join(dir, clip),
    });
    await online(key);
    clipSec = await probeSeconds(join(dir, clip));
  } catch (error) {
    await keptResultFailed(key, { segment: id }, segment.requestId, error);
    return;
  }
  const step = { segment: id };
  const current = jobs.get(key) ?? job;
  const added = redoFits(rejectSegmentClip(current, id, url), step, underwayOf(key), clipRatesNow())
    ? await clipAddedLettering({
        clipPath: join(dir, clip),
        stillPath: join(dir, frame.file),
        shot: { index: segmentAnchor(segment), rejectedClips: segment.rejectedClips },
        sessionId: job.sessionId,
      })
    : null;
  let setAsideNow = false;
  const next = added
    ? await update(key, (j) => {
        const redone = rejectSegmentClip(j, id, url);
        setAsideNow = redone !== j && redoFits(redone, step, underwayOf(key), clipRatesNow());
        return setAsideNow ? redone : j;
      })
    : null;
  if (setAsideNow) {
    const setAside = revFile(job, `speech-${id}-rejected-${attempt}`, "mp4");
    await rename(join(dir, clip), join(dir, setAside));
    const now = next?.segments?.find((s) => s.id === id);
    console.log(
      `[video] speech ${id}: clip set aside as ${setAside} (${added}); now ${now?.state}`,
    );
    return;
  }
  let speech: Awaited<ReturnType<typeof heardSpeech>>;
  try {
    speech = await heardSpeech(join(dir, clip), clipSec);
  } catch (error) {
    await keptResultFailed(key, { segment: id }, segment.requestId, error);
    return;
  }
  if (!speech) {
    await update(key, (j) => stepReportedFailure(j, { segment: id }, NO_SPEECH_HEARD));
    return;
  }
  const cutOff = speechCutOff(speech, clipSec);
  const saved = await update(key, (j) => {
    const heard = heardWithinCeiling(
      j,
      id,
      url,
      { clip, clipSec, speech, cutOff },
      underwayOf(key),
      clipRatesNow(),
    );
    return jobPhase(heard) === "voice" ? { ...heard, phaseStartedAt: nowIso() } : heard;
  });
  const askedAgain = saved?.segments?.find((s) => s.id === id)?.cutOffs !== segment.cutOffs;
  if (askedAgain) {
    const setAside = revFile(job, `speech-${id}-cut-${attempt}`, "mp4");
    await rename(join(dir, clip), join(dir, setAside));
    console.log(`[video] speech ${id}: speech runs to the end, asked again longer`);
  }
}

const SAMPLE_TOO_SHORT_TO_SWAP = "Mẫu giọng ngắn quá để thay giọng";

export async function runSubmitSwap(key: string, job: VideoJob, id: string) {
  const segment = job.segments?.find((s) => s.id === id);
  if (!segment || !swapping(segment) || segment.swap.state !== "queued") return;
  if (segment.swap.requestId || jobs.get(key)?.status !== "running") return;
  if (await heldByAnEarlierSend(key, { swap: id })) return;
  if (refusesSending(segment.refused, "swap", SWAP_MODEL.id, segment.text)) {
    await update(key, (j) => refusedWordsHeldBack(j, { swap: id }));
    return;
  }
  try {
    await assertFfmpegBeforeAnyPaidStep();
    const voice = voiceOf(job, segment.characterId);
    if (!voice?.ready) return;
    const sample = await voiceSampleFor(job, videoModel(segment.model), samplePath(voice.file));
    if (!sample) {
      await update(key, (j) => stepReportedFailure(j, { swap: id }, SAMPLE_TOO_SHORT_TO_SWAP));
      return;
    }
    const sampleSec = await probeSeconds(sample);
    const sending = await markSending(key, { swap: id });
    const marked = sending?.segments?.find((s) => s.id === id);
    if (!sending || !marked || !swapping(marked)) return;
    if (sending.status !== "running" || marked.swap.state !== "queued") {
      await patchSwapOf(key, id)({ sending: undefined });
      return;
    }
    const requestId = await submitSwap({
      job,
      segment: marked,
      clipPath: join(jobDir(job), marked.swap.own.clip),
      samplePath: sample,
      sampleSec,
      prompt: segmentSwapPrompt(job, marked),
    });
    const stored = await keepSentId({ swap: id }, () =>
      patchSwapOf(
        key,
        id,
      )({
        state: "rendering",
        requestId,
        submittedAt: nowIso(),
        sampleSec,
        sending: undefined,
      }),
    );
    if (stored) await online(key);
  } catch (error) {
    if (await uncertainSubmission(key, { swap: id }, error)) return;
    if (isNetworkError(error) && !providerBusy(error)) await offline(key, error);
    else await update(key, (j) => stepThrew(j, { swap: id }, error, Date.now()));
  }
}

const patchSwapOf = (key: string, id: string) => (patch: Partial<VoiceSwap>) =>
  update(key, (j) => ({
    ...j,
    segments: j.segments?.map((s) =>
      s.id === id && s.swap ? { ...s, swap: { ...s.swap, ...patch } } : s,
    ),
  }));

export async function runPollSwap(key: string, job: VideoJob, id: string) {
  const segment = job.segments?.find((s) => s.id === id);
  const requestId = segment?.swap?.requestId;
  if (!segment || !swapping(segment) || !requestId) return;
  const { swap } = segment;
  let url = swap.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { swap: id }, "clip", swap, () => pollSwap(job, segment));
    if (!result) return;
    const outcome = await afterTheDeadline(key, { swap: id }, "clip", swap, result.state, () =>
      cancelSwap(segment),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        endedPastTheDeadline(
          outcome,
          chargedIfStillBilled(
            outcome,
            j,
            "voice",
            swapStep(id),
            swapEstimateUsd(j, segment),
            swap.requestId,
          ),
          { swap: id },
        ),
      );
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      if (await sentAgainAfterBusyAnswer(key, { swap: id }, swap.requestId, result)) return;
      await update(key, (j) => stepReportedFailure(j, { swap: id }, result.message));
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, "voice", swapStep(id), cost, swap.requestId),
      segments: j.segments?.map((s) =>
        s.id === id && s.swap
          ? {
              ...s,
              swap: { ...s.swap, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed },
            }
          : s,
      ),
    }));
  }
  await keepSwap(key, job, segment, { requestId, url });
}

async function keepSwap(
  key: string,
  job: VideoJob,
  segment: SwappingSegment,
  paid: { requestId: string; url: string },
) {
  const { requestId, url } = paid;
  const id = segment.id;
  const dir = jobDir(job);
  const clip = revFile(job, `speech-${id}-voice`, "mp4");
  let clipSec: number;
  let speech: Awaited<ReturnType<typeof heardSpeech>>;
  try {
    await downloadSwap({
      url,
      segment,
      clipPath: join(dir, segment.swap.own.clip),
      out: join(dir, clip),
    });
    await online(key);
    clipSec = await probeSeconds(join(dir, clip));
    speech = await heardSpeech(join(dir, clip), clipSec);
  } catch (error) {
    await keptResultFailed(key, { swap: id }, requestId, error);
    return;
  }
  if (!speech) {
    await update(key, (j) => stepReportedFailure(j, { swap: id }, NO_SPEECH_HEARD));
    return;
  }
  const heard = { clip, clipSec, speech };
  await update(key, (j) => {
    const next = swapHeard(j, id, url, heard);
    return jobPhase(next) === "voice" ? { ...next, phaseStartedAt: nowIso() } : next;
  });
}
