import { join } from "node:path";
import { STEP } from "../../../shared/cost/charges";
import { soundAskUsd } from "../../../shared/cost/estimate";
import { accountRefused, isNetworkError, providerBusy } from "../../../shared/net-error";
import { timedOutMessage } from "../../../shared/request-deadline";
import { type JobSound, soundToSend } from "../../../shared/sound";
import { revFile, stepReportedFailure, stepThrew, type VideoJob } from "../../../shared/video-job";
import { probeSeconds } from "../ffmpeg";
import { soundMaker } from "../sounds";
import {
  afterTheDeadline,
  charged,
  chargedIfStillBilled,
  keepSentId,
  keptResultFailedOffNetwork,
  markSending,
  offline,
  pollAnswer,
  uncertainSubmission,
} from "./plumbing";
import { jobDir, jobs, nowIso } from "./state";
import { update } from "./store";

const patchSoundOf = (key: string, id: string) => (patch: Partial<JobSound>) =>
  update(key, (j) => ({
    ...j,
    sounds: j.sounds?.map((s) => (s.id === id ? { ...s, ...patch } : s)),
  }));

async function soundFailed(key: string, id: string, message: string) {
  const next = await update(key, (j) => stepReportedFailure(j, { sound: id }, message));
  const sound = next?.sounds?.find((s) => s.id === id);
  console.warn(
    `[video] sound ${id} failed (${message}); ${sound?.dropped ? "the video goes without it" : "one more try"}`,
  );
}

export async function runSubmitSound(key: string, job: VideoJob, id: string) {
  const sound = job.sounds?.find((s) => s.id === id);
  if (!sound || !soundToSend(sound) || jobs.get(key)?.status !== "running") return;
  const marked = (await markSending(key, { sound: id }))?.sounds?.find((s) => s.id === id);
  if (!marked) return;
  try {
    const { requestId, model } = await soundMaker(job).submit(job, marked);
    await keepSentId({ sound: id }, () =>
      patchSoundOf(key, id)({ requestId, model, submittedAt: nowIso(), sending: undefined }),
    );
  } catch (error) {
    if (await uncertainSubmission(key, { sound: id }, error)) return;
    if (isNetworkError(error) && !providerBusy(error)) await offline(key, error);
    else if (accountRefused(error)) {
      await update(key, (j) => stepThrew(j, { sound: id }, error, Date.now()));
    } else await soundFailed(key, id, (error as Error).message || String(error));
  }
}

export async function runPollSound(key: string, job: VideoJob, id: string) {
  const sound = job.sounds?.find((s) => s.id === id);
  if (!sound?.requestId || sound.file || sound.dropped) return;
  const maker = soundMaker(job);
  let url = sound.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { sound: id }, "sound", sound, () =>
      maker.poll(job, sound),
    );
    if (!result) return;
    const outcome = await afterTheDeadline(key, { sound: id }, "sound", sound, result.state, () =>
      maker.cancel(job, sound),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        chargedIfStillBilled(
          outcome,
          j,
          "sound",
          STEP.sound(id),
          soundAskUsd(j, sound),
          sound.requestId,
        ),
      );
      await soundFailed(key, id, timedOutMessage("sound"));
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      await soundFailed(key, id, result.message);
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, "sound", STEP.sound(id), cost, sound.requestId),
      sounds: j.sounds?.map((s) =>
        s.id === id ? { ...s, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed } : s,
      ),
    }));
  }
  const file = revFile(job, `sound-${id.replace(/[^a-z0-9-]+/gi, "-")}`, "mp3");
  try {
    await maker.download(job, url, sound, join(jobDir(job), file));
    const fileSec = await probeSeconds(join(jobDir(job), file));
    await patchSoundOf(key, id)({ file, fileSec, error: undefined });
  } catch (error) {
    if (isNetworkError(error)) return;
    await keptResultFailedOffNetwork(key, { sound: id }, sound.requestId, error);
  }
}
