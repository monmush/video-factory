import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withoutCutMarks } from "../../../shared/download";
import { OUTPUT_SIZE } from "../../../shared/output-size";
import {
  followingSubtitles,
  hasSubtitles,
  needsRecut,
  recutFailed,
  recutFile,
  recutMade,
  recutSkipped,
  subtitlesFlag,
  subtitlesWanted,
} from "../../../shared/recut";
import { heldSpans, holdInserts, lineOffsets } from "../../../shared/shot-plan";
import { placeLayers } from "../../../shared/sound";
import { buildAss, wordCues } from "../../../shared/subtitles";
import {
  holdsSec,
  type JobShot,
  jobSoundCues,
  jobSoundSource,
  revFile,
  type VideoJob,
} from "../../../shared/video-job";
import { getWorkspace } from "../../store";
import {
  assembleOverDialogue,
  assertFfmpegBeforeAnyPaidStep,
  audible,
  exactClip,
  frameCount,
  insertSilence,
  integratedLufs,
  mixSoundtrack,
  probeSeconds,
} from "../ffmpeg";
import { ensureLoaded } from "./loading";
import { fail } from "./plumbing";
import { jobDir, jobs } from "./state";
import { measuredSince, update } from "./store";

async function subtitlesWantedIn(sessionId: string): Promise<boolean> {
  const session = (await getWorkspace()).sessions.find((s) => s.id === sessionId);
  return subtitlesWanted(session?.settings);
}

async function cutOnDisk(job: VideoJob): Promise<boolean> {
  const dir = jobDir(job);
  const files = [job.dialogue, ...job.shots.map((s) => s.clip)];
  if (files.some((file) => !file)) return false;
  const found = await Promise.all(
    files.map((file) =>
      access(join(dir, file as string)).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.every(Boolean);
}

export async function followSubtitlesOf(key: string): Promise<void> {
  const job = jobs.get(key);
  if (!job) return;
  const wanted = await subtitlesWantedIn(job.sessionId);
  const onDisk = needsRecut(job, wanted) && (await cutOnDisk(job));
  if (followingSubtitles(job, wanted, onDisk) === job) return;
  await update(key, (j) => followingSubtitles(j, wanted, onDisk));
}

export async function followSubtitles(sessionId: string): Promise<void> {
  await ensureLoaded();
  const keys = [...jobs.entries()]
    .filter(([, job]) => job.sessionId === sessionId)
    .map(([key]) => key);
  for (const key of keys) await followSubtitlesOf(key);
}

async function soundLayers(job: VideoJob, shots: JobShot[], totalSec: number) {
  const dir = jobDir(job);
  const layers = job.sounds?.length
    ? jobSoundSource(job).layers(jobSoundCues(job), job.sounds)
    : [];
  const mixed = [];
  for (const placed of placeLayers(layers, totalSec)) {
    const { layer } = placed;
    const clip = layer.kind === "clip" ? shots.find((s) => s.index === layer.shot)?.clip : null;
    const path = layer.kind === "file" ? join(dir, layer.file) : clip ? join(dir, clip) : null;
    if (!path) continue;
    const measuredLufs = await integratedLufs(path).catch(() => Number.NEGATIVE_INFINITY);
    if (audible(measuredLufs)) mixed.push({ path, mix: { placed, measuredLufs } });
  }
  return mixed;
}

async function assembleCut(
  job: VideoJob,
  work: string,
  subtitles: boolean,
  progress: (share: number) => void,
): Promise<string> {
  const dir = jobDir(job);
  await assertFfmpegBeforeAnyPaidStep();
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const shots = [...job.shots].sort((a, b) => a.index - b.index);
  const exact: string[] = [];
  for (const [i, shot] of shots.entries()) {
    const out = join(work, `clip-${String(i + 1).padStart(2, "0")}.mp4`);
    await exactClip(
      join(dir, shot.clip as string),
      frameCount(shot.start ?? 0, shot.end ?? 0),
      out,
      OUTPUT_SIZE,
    );
    exact.push(out);
    progress(((i + 1) / shots.length) * 0.5);
  }
  const inserts = holdInserts(shots.map((s) => ({ line: s.lineIndex, hold: s.hold, end: s.end })));
  const offsets = lineOffsets(job.lines.length, inserts);
  const total =
    job.dialogueSec !== undefined ? job.dialogueSec + holdsSec(shots) : (shots.at(-1)?.end ?? 0);
  let dialogue = join(dir, job.dialogue as string);
  if (inserts.length) {
    const held = join(work, "dialogue-held.mp3");
    await insertSilence(dialogue, job.dialogueSec ?? 0, inserts, held);
    dialogue = held;
  }
  const assFile = subtitles ? join(work, "subtitles.ass") : null;
  if (assFile) {
    const spans = job.lines.map((_, i) => {
      const mine = shots.filter((s) => s.lineIndex === i);
      if (job.lineSpans?.[i]) return heldSpans([job.lineSpans[i]], [offsets[i] ?? 0])[0];
      if (!mine.length) return undefined;
      return {
        start: Math.min(...mine.map((s) => s.start ?? 0)),
        end: Math.max(...mine.map((s) => s.end ?? 0)),
      };
    });
    await writeFile(assFile, buildAss(wordCues(job.lines, spans), OUTPUT_SIZE), "utf8");
  }
  const soundtrack = join(work, "soundtrack.wav");
  const voiceOnly = { voice: dialogue, layers: [], totalSec: total, out: soundtrack };
  const layers = await soundLayers(job, shots, total).catch((error) => {
    console.warn("[video] sounds left out:", (error as Error).message);
    return [];
  });
  await mixSoundtrack({ ...voiceOnly, layers }).catch((error) => {
    if (!layers.length) throw error;
    console.warn("[video] sounds left out of the mix:", (error as Error).message);
    return mixSoundtrack(voiceOnly);
  });
  const tmp = join(work, "final.mp4");
  await assembleOverDialogue(
    exact,
    soundtrack,
    assFile,
    join(work, "clips.txt"),
    tmp,
    total,
    (share) => progress(0.5 + share * 0.5),
  );
  return tmp;
}

function progressReporter(key: string, applies: (job: VideoJob) => boolean) {
  let lastShare = -1;
  return (share: number) => {
    if (share - lastShare < 0.04 && share < 1) return;
    lastShare = share;
    void update(key, (j) => (applies(j) ? { ...j, assembleProgress: share } : j));
  };
}

export async function runAssemble(key: string, job: VideoJob) {
  const dir = jobDir(job);
  const work = join(dir, "assembly");
  const startedAt = Date.now();
  const progress = progressReporter(key, (j) => !j.final);
  try {
    const subtitles = await subtitlesWantedIn(job.sessionId);
    const tmp = await assembleCut(job, work, subtitles, progress);
    const final = revFile(job, "final", "mp4");
    await rename(tmp, join(dir, final));
    const finalSec = await probeSeconds(join(dir, final));
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
    measuredSince("assemble", startedAt);
    await update(key, ({ subtitles: _, ...j }) => ({
      ...withoutCutMarks(j),
      final,
      finalSec,
      ...subtitlesFlag(subtitles),
      cutRev: j.rev ?? 0,
      assembleProgress: undefined,
    }));
    await followSubtitlesOf(key);
  } catch (error) {
    await fail(key, error);
  }
}

const RECUT_FAILED = "Không ghép lại được video";

export async function runRecut(key: string, job: VideoJob) {
  const from = job.final;
  if (!from) return;
  const dir = jobDir(job);
  const work = join(dir, "recut");
  const recutting = (j: VideoJob) => Boolean(j.recut) && j.final === from;
  try {
    const subtitles = await subtitlesWantedIn(job.sessionId);
    if (subtitles === hasSubtitles(job)) {
      await update(key, (j) => recutSkipped(j, from));
      return;
    }
    const tmp = await assembleCut(job, work, subtitles, progressReporter(key, recutting));
    const current = jobs.get(key);
    if (!current || !recutting(current)) return;
    const final = recutFile(from, subtitles);
    await rename(tmp, join(dir, final));
    const finalSec = await probeSeconds(join(dir, final));
    await update(key, (j) => recutMade(j, from, { final, finalSec, subtitles }));
    await followSubtitlesOf(key);
  } catch (error) {
    console.error("[video] could not re-assemble", error);
    await update(key, (j) => recutFailed(j, from, RECUT_FAILED));
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
