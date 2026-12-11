import { rename } from "node:fs/promises";
import { join } from "node:path";
import { rejectClip } from "../../../shared/clip-check";
import { redoFits } from "../../../shared/cost/ceiling";
import { STEP, shotChargeKind } from "../../../shared/cost/charges";
import { shotEstimateUsd } from "../../../shared/cost/estimate";
import { NO_MODEL_TAKES_IT } from "../../../shared/mishaps";
import { motionAttempt, shotAskedSec, withModelsPassedOver } from "../../../shared/model-requests";
import { isNetworkError, providerBusy } from "../../../shared/net-error";
import { OUTPUT_SIZE } from "../../../shared/output-size";
import { timedOutMessage } from "../../../shared/request-deadline";
import {
  frameFor,
  type JobShot,
  jobPhase,
  liveSeconds,
  madeByProvider,
  revFile,
  stepReportedFailure,
  stepThrew,
  type VideoJob,
} from "../../../shared/video-job";
import type { VideoModel } from "../../../shared/video-models";
import { clipAddedLettering } from "../clip-check";
import { frameCount, probeSeconds, speechShotClip, stillClip } from "../ffmpeg";
import { cancelShot, download, pollMotion, submitMotion } from "../steps";
import { clipFromAnotherVideo, replayedFromMaterial } from "./pictures";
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
  stillQueuedToSend,
  uncertainSubmission,
} from "./plumbing";
import { underwayOf } from "./slots";
import { clipRatesNow, jobDir, jobs, nowIso } from "./state";
import { measuredSince, update } from "./store";

export async function runSubmitShot(key: string, job: VideoJob, index: number) {
  const shot = job.shots[index];
  if (!shot || shot.end === undefined || shot.start === undefined) return;
  if (await heldByAnEarlierSend(key, { shot: index })) return;
  const dir = jobDir(job);
  const frame = frameFor(job, shot);
  try {
    if (!frame?.file) throw new Error("Thiếu khung hình");
    if (!stillQueuedToSend(key, index)) return;
    if (await replayedFromMaterial(key, job, shot, frame)) return;
    if (await clipFromAnotherVideo(key, job, shot, frame)) return;
    if (!stillQueuedToSend(key, index)) return;
    if (!madeByProvider(shot)) {
      const clip = revFile(job, `shot-${String(index + 1).padStart(2, "0")}`, "mp4");
      const spoken = shot.speech && job.segments?.find((g) => g.id === shot.speech)?.clip;
      if (shot.speech) {
        if (!spoken) throw new Error("Thiếu lời nói");
        await speechShotClip(
          join(dir, spoken),
          shot.cutFrom ?? 0,
          frameCount(shot.start, shot.end),
          join(dir, clip),
          OUTPUT_SIZE,
        );
      } else {
        await stillClip(
          join(dir, frame.file),
          frameCount(shot.start, shot.end),
          join(dir, clip),
          OUTPUT_SIZE,
        );
      }
      const clipSec = await probeSeconds(join(dir, clip));
      await update(key, (j) => {
        const done = {
          ...j,
          shots: j.shots.map((s) =>
            s.index === index ? { ...s, state: "done" as const, clip, clipSec } : s,
          ),
        };
        return jobPhase(done) === "assemble"
          ? { ...done, phaseStartedAt: nowIso(), assembleProgress: 0 }
          : done;
      });
      return;
    }
    const sending = await markSending(key, { shot: index });
    const marked = sending?.shots[index];
    if (!sending || !marked) return;
    const model = await motionModelFor(key, sending, marked);
    if (!model) return;
    const sent = await submitMotion(sending, marked, model, join(dir, frame.file));
    const stored = await keepSentId({ shot: index }, () =>
      update(key, (j) => ({
        ...j,
        shots: j.shots.map((s) =>
          s.index === index
            ? { ...s, state: "rendering", ...sent, submittedAt: nowIso(), sending: undefined }
            : s,
        ),
      })),
    );
    if (stored) await online(key);
  } catch (error) {
    if (await uncertainSubmission(key, { shot: index }, error)) return;
    if (isNetworkError(error) && !providerBusy(error)) await offline(key, error);
    else await update(key, (j) => stepThrew(j, { shot: index }, error, Date.now()));
  }
}

export async function runPollShot(key: string, job: VideoJob, index: number) {
  const shot = job.shots[index];
  if (!shot?.requestId) return;
  const dir = jobDir(job);
  let url = shot.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { shot: index }, "clip", shot, () =>
      pollMotion(job, shot, clipRatesNow()),
    );
    if (!result) return;
    const outcome = await afterTheDeadline(key, { shot: index }, "clip", shot, result.state, () =>
      cancelShot(job, shot),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        stepReportedFailure(
          chargedIfStillBilled(
            outcome,
            j,
            shotChargeKind(shot),
            STEP.shot(index),
            shotEstimateUsd(j, shot, clipRatesNow()),
            shot.requestId,
          ),
          { shot: index },
          timedOutMessage("clip"),
        ),
      );
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      if (await sentAgainAfterBusyAnswer(key, { shot: index }, shot.requestId, result)) return;
      await update(key, (j) => stepReportedFailure(j, { shot: index }, result.message));
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, shotChargeKind(shot), STEP.shot(index), cost, shot.requestId),
      shots: j.shots.map((s) =>
        s.index === index
          ? { ...s, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed }
          : s,
      ),
    }));
    measuredSince("shot", Date.parse(shot.submittedAt ?? ""));
  }
  const clip = revFile(job, `shot-${String(index + 1).padStart(2, "0")}`, "mp4");
  let clipSec: number;
  try {
    await download(url, join(dir, clip), {
      seconds: shotAskedSec(job, shot) ?? liveSeconds(job, shot),
    });
    await online(key);
    clipSec = await probeSeconds(join(dir, clip));
  } catch (error) {
    await keptResultFailed(key, { shot: index }, shot.requestId, error);
    return;
  }
  if (await clipRejected(key, job, shot, url, clip)) return;
  await update(key, (j) => {
    const done = {
      ...j,
      shots: j.shots.map((s) =>
        s.index === index ? { ...s, state: "done" as const, clip, clipSec } : s,
      ),
    };
    return jobPhase(done) === "assemble"
      ? { ...done, phaseStartedAt: nowIso(), assembleProgress: 0 }
      : done;
  });
}

async function clipRejected(
  key: string,
  job: VideoJob,
  shot: JobShot,
  url: string,
  clip: string,
): Promise<boolean> {
  const frame = frameFor(job, shot);
  if (!frame?.file) return false;
  const step = { shot: shot.index };
  const current = jobs.get(key) ?? job;
  if (!redoFits(rejectClip(current, shot.index, url), step, underwayOf(key), clipRatesNow()))
    return false;
  const dir = jobDir(job);
  const added = await clipAddedLettering({
    clipPath: join(dir, clip),
    stillPath: join(dir, frame.file),
    shot,
    sessionId: job.sessionId,
  });
  if (!added) return false;
  let setAsideNow = false;
  const next = await update(key, (j) => {
    const redone = rejectClip(j, shot.index, url);
    setAsideNow = redone !== j && redoFits(redone, step, underwayOf(key), clipRatesNow());
    return setAsideNow ? redone : j;
  });
  if (!setAsideNow) return false;
  const number = String(shot.index + 1).padStart(2, "0");
  const setAside = revFile(job, `shot-${number}-rejected-${(shot.rejectedClips ?? 0) + 1}`, "mp4");
  await rename(join(dir, clip), join(dir, setAside));
  const now = next?.shots[shot.index];
  console.log(
    `[video] shot ${shot.index + 1}: clip set aside as ${setAside} (${added}); now ${now?.state}, redos ${now?.autoRedos ?? 0} for the shot, ${next?.autoRedos ?? 0} for the video`,
  );
  return true;
}

async function motionModelFor(
  key: string,
  job: VideoJob,
  shot: JobShot,
): Promise<VideoModel | null> {
  const { model, longPrompt } = motionAttempt(job, shot);
  if (longPrompt.length) {
    await update(key, (j) => ({
      ...j,
      shots: j.shots.map((s) =>
        s.index === shot.index ? withModelsPassedOver(s, longPrompt, "long-prompt", nowIso()) : s,
      ),
    }));
  }
  if (model) return model;
  await update(key, (j) => stepReportedFailure(j, { shot: shot.index }, NO_MODEL_TAKES_IT));
  return null;
}
