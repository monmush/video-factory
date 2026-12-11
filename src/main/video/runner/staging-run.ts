import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { withFirstPass } from "../../../shared/cost/estimate";
import type { LiveDirection } from "../../../shared/live-plan";
import { reworded } from "../../../shared/reworded";
import type { ShotPlan } from "../../../shared/shot-plan";
import { dialogueCuts, speechTimeline } from "../../../shared/speech";
import { stagingOutdated } from "../../../shared/staging-status";
import {
  applyLivePlan,
  applyPlan,
  placedOnTimeline,
  revFile,
  type VideoJob,
  withDialogue,
  withSpeech,
} from "../../../shared/video-job";
import { getBoard } from "../../board";
import { writeJsonAtomic } from "../../paths";
import { directJob } from "../director";
import { assertFfmpegBeforeAnyPaidStep, joinSpeech } from "../ffmpeg";
import { readLook } from "../look";
import { availabilityIn, stagingMaterial } from "../material-staging";
import { StagingStopped } from "../staging";
import { placedForStaging, seriesStaged } from "./pictures";
import { fail } from "./plumbing";
import { clipRatesNow, jobDir, nowIso } from "./state";
import { measuredSince, update } from "./store";

export async function runPlan(key: string, given: VideoJob, signal: AbortSignal) {
  const startedAt = Date.now();
  let releaseScene: () => void = () => undefined;
  try {
    await mkdir(jobDir(given), { recursive: true });
    const job = await placedForStaging(key, given);
    const { material, release } = await stagingMaterial(job, seriesStaged(job), signal);
    releaseScene = release;
    let shown = "";
    const onSteps = (steps: string[]) => {
      const now = steps.join("\n");
      if (now === shown) return;
      shown = now;
      void update(key, (j) => (j.plan ? j : { ...j, planningSteps: steps }));
    };
    const { plan, live } = await directJob(job, jobDir(job), onSteps, signal, material);
    const script = (await getBoard(job.sessionId)).scripts.find((s) => s.id === job.scriptId);
    if (signal.aborted || (job.planning && stagingOutdated(job, script))) {
      console.log(`[video] ${job.scriptId}: staging dropped, the script changed`);
      return;
    }
    await settleStaged(key, job, plan, live);
    measuredSince("plan", startedAt);
  } catch (error) {
    if (signal.aborted || error instanceof StagingStopped) return;
    await fail(key, error);
  } finally {
    releaseScene();
  }
}

export async function settleStaged(
  key: string,
  job: VideoJob,
  plan: ShotPlan,
  live: LiveDirection | undefined,
): Promise<void> {
  await writeJsonAtomic(join(jobDir(job), "plan.json"), plan);
  if (live) await writeJsonAtomic(join(jobDir(job), "live-plan.json"), live);
  const available = await availabilityIn(job.seriesId);
  const firstOfSeries = !(await readLook(job.seriesId));
  await update(key, (j) => {
    if (j.plan || j.createdAt !== job.createdAt) return j;
    const { planningSteps: _, restageFrom: __, rewordedFrom: from, ...rest } = j;
    const applied = live ? applyLivePlan(rest, live) : applyPlan(rest, plan);
    const planned = from ? { ...applied, reworded: reworded(from, applied.shots) } : applied;
    const staging = available(
      withSpeech({
        ...planned,
        stagedDirection: job.direction ?? [],
        ...(live ? { pause: firstOfSeries && !j.reviewed } : {}),
        phaseStartedAt: nowIso(),
      }),
    );
    return staging.status === "idle" ? staging : withFirstPass(staging, nowIso(), clipRatesNow());
  });
}

export async function runSpeechTimeline(key: string, job: VideoJob) {
  const dir = jobDir(job);
  try {
    await assertFfmpegBeforeAnyPaidStep();
    const segments = job.segments ?? [];
    const heard = segments.flatMap((s) =>
      s.clip && s.clipSec && s.speech
        ? [{ id: s.id, line: s.line, text: s.text, clipSec: s.clipSec, speech: s.speech }]
        : [],
    );
    if (!segments.length || heard.length !== segments.length) throw new Error("Thiếu lời nói");
    const timeline = speechTimeline(heard, job.lines.length);
    if (!job.dialogue) {
      const dialogue = revFile(job, "dialogue", "mp3");
      const work = join(dir, "speech-work");
      await rm(work, { recursive: true, force: true });
      await mkdir(work, { recursive: true });
      const clipOf = (id: string) => segments.find((s) => s.id === id)?.clip;
      const cuts = dialogueCuts(timeline.pieces, clipOf, job.spokenBefore);
      await joinSpeech(
        cuts.map((c) => ({ clip: join(dir, c.file), from: c.from, to: c.to })),
        work,
        join(dir, dialogue),
      );
      await rm(work, { recursive: true, force: true }).catch(() => undefined);
      await update(key, (j) => withDialogue(j, dialogue, timeline, nowIso()));
      return;
    }
    await update(key, (j) => placedOnTimeline(j, timeline, nowIso()));
  } catch (error) {
    await fail(key, error);
  }
}
