import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { redoFits } from "../../../shared/cost/ceiling";
import { STEP } from "../../../shared/cost/charges";
import { frameUsd } from "../../../shared/cost/estimate";
import { PLACE_PICTURE_STEP, placePictureToMake } from "../../../shared/cost/place-picture-cost";
import type { Asset, PictureMade } from "../../../shared/ipc";
import { plannedMotion } from "../../../shared/material";
import { type MishapKind, mishapOfError } from "../../../shared/mishaps";
import { shotAskedSec } from "../../../shared/model-requests";
import { isNetworkError, providerBusy } from "../../../shared/net-error";
import { productPhotoFile, productPhotos } from "../../../shared/product-photos";
import { timedOutMessage } from "../../../shared/request-deadline";
import { PLACE_GONE, placeGone, placeOfVideo } from "../../../shared/series-place";
import {
  mayReplayClip,
  mayTakeFromMaterial,
  sharedClip,
  sharedPicture,
} from "../../../shared/shared-material";
import { onScreenCast } from "../../../shared/shot-plan";
import {
  actionKey,
  frameModelId,
  frameProducts,
  type JobFrame,
  type JobShot,
  jobPhase,
  plannedRequestText,
  stepReportedFailure,
  stepThrew,
  stillKeptWithFlag,
  stillModelId,
  stillRefused,
  stillToDrawAgain,
  type VideoJob,
} from "../../../shared/video-job";
import { getBoard } from "../../board";
import { accountRefusedOnSend, UncertainSubmission } from "../../fal";
import { placeMaterialFile, recordUse } from "../../material";
import { assetDir } from "../../media";
import { shareFile } from "../../share-file";
import { getWorkspace } from "../../store";
import { checkStill } from "../checks";
import { assertFfmpegBeforeAnyPaidStep, probeSeconds } from "../ffmpeg";
import { lookPath, lookStill, readLook } from "../look";
import { reusing, storedClip, storedPicture } from "../material-staging";
import { choosePlace } from "../place-choice";
import { pictureForPlace } from "../place-picture";
import {
  cancelFrame,
  coverFrame,
  download,
  type FrameInputs,
  type LiveFiles,
  pollFrame,
  pollLiveFrame,
  submitFrame,
  submitLiveFrame,
} from "../steps";
import { FACE_STILL_SHOWN, NO_PROBLEM, stillVerdict } from "../still-people";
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
import { heldForAnotherVideo, underwayOf } from "./slots";
import {
  actionsHeldUntil,
  assets,
  clipRatesNow,
  frameFile,
  jobDir,
  jobKey,
  jobs,
  nowIso,
  planned,
  shotClipFile,
} from "./state";
import { measuredSince, update } from "./store";

export const seriesStaged = (job: VideoJob) => () =>
  [...jobs.values()].filter(
    (j) => j.seriesId === job.seriesId && j.plan && jobKey(j) !== jobKey(job),
  );

export async function placedForStaging(key: string, job: VideoJob): Promise<VideoJob> {
  const ws = await getWorkspace();
  const series = ws.series.find((s) => s.id === job.seriesId);
  const choosing = Boolean(series?.inventPlaces && job.useEnvironment && !job.placeChosen);
  const placeId = choosing ? await choosePlace(job, jobDir(job)) : job.placeId;
  const all = await assets();
  const placed = await update(key, (j) => {
    if (j.createdAt !== job.createdAt) return j;
    const chosen = choosing && placeId ? { ...j, placeId, placeChosen: true as const } : j;
    return withPlacePicture(chosen, all);
  });
  return placed && placed.createdAt === job.createdAt ? placed : job;
}

export function withPlacePicture(job: VideoJob, all: readonly Asset[]): VideoJob {
  const place = job.useEnvironment ? all.find((a) => a.id === job.placeId) : undefined;
  if (place && !place.images.length) return job.placePicture ? job : { ...job, placePicture: {} };
  if (!job.placePicture) return job;
  const { placePicture: _, ...rest } = job;
  return rest;
}

export async function frameInputs(job: VideoJob): Promise<FrameInputs | null> {
  const ws = await getWorkspace();
  const place = placeOfVideo(job, ws.assets);
  if (!place || !job.plan) return null;
  const wide = job.frames.find((f) => f.kind === "wide");
  const cast = new Map(ws.assets.filter((a) => a.kind === "character").map((a) => [a.id, a]));
  const look = await readLook(job.seriesId);
  const lookPaths = new Map<string, string>();
  for (const seat of job.plan.seats) {
    const character = cast.get(seat.characterId);
    const file = character && lookStill(look, seat, character, place);
    if (file) lookPaths.set(seat.characterId, lookPath(job.seriesId, file));
  }
  return {
    plan: job.plan,
    place,
    cast,
    widePath: wide?.file ? join(jobDir(job), wide.file) : undefined,
    lookPaths,
    productNames: ws.assets.filter((a) => a.kind === "product").map((a) => a.name),
    products: new Map(ws.assets.filter((a) => a.kind === "product").map((a) => [a.id, a])),
  };
}

const patchFrameOf = (key: string, frameId: string) => (patch: Partial<JobFrame>) =>
  update(key, (j) => ({
    ...j,
    frames: j.frames.map((f) => (f.id === frameId ? { ...f, ...patch } : f)),
  }));

async function sendMarked(key: string, frameId: string, inputs: FrameInputs): Promise<boolean> {
  const job = await markSending(key, { frame: frameId });
  const marked = job?.frames.find((f) => f.id === frameId);
  if (!job || !marked) return false;
  const model = stillModelId(job, marked);
  const sent = await sendFrame(job, marked, inputs);
  return keepSentId({ frame: frameId }, () =>
    patchFrameOf(key, frameId)({ ...sent, model, submittedAt: nowIso(), sending: undefined }),
  );
}

export async function runFrame(key: string, job: VideoJob, frameId: string) {
  const frame = job.frames.find((f) => f.id === frameId);
  if (!frame) return;
  if (await heldByAnEarlierSend(key, { frame: frameId })) return;
  const patchFrame = patchFrameOf(key, frameId);
  const dir = jobDir(job);
  try {
    await assertFfmpegBeforeAnyPaidStep();
    await mkdir(dir, { recursive: true });
    const all = await assets();
    if (placeGone(job, all)) throw new Error(PLACE_GONE);
    const inputs = job.useEnvironment ? await frameInputs(job) : null;
    if (!inputs && frame.kind === "product") {
      const product = all.find((a) => a.id === frame.productId);
      const photo = product && productPhotos(product)[0];
      if (!product || !photo) throw new Error("Sản phẩm chưa có ảnh");
      const file = frameFile(job, frame);
      await shareFile(join(assetDir(product.id), productPhotoFile(photo)), join(dir, file));
      await patchFrame({ file, source: "photo" });
      return;
    }
    if (!inputs) {
      const character = all.find((a) => a.id === frame.characterId);
      if (!character) throw new Error("Không tìm thấy nhân vật");
      const file = await coverFrame(character, dir);
      await patchFrame({ file, source: "cover" });
      return;
    }
    if (await takenFromMaterial(key, job, frame)) return;
    if (await pictureFromAnotherVideo(key, job, frame)) return;
    const kept = frame.kind === "character" && inputs.lookPaths?.get(frame.characterId ?? "");
    if (kept && !frame.note && !planned(job, frame)) {
      const file = frameFile(job, frame);
      await shareFile(kept, join(dir, file));
      await patchFrame({ file, source: "look" });
      return;
    }
    if (jobs.get(key)?.status !== "running") return;
    const drawn = placePictureToMake(job)
      ? await frameInputs(await placeDrawnFor(key, job))
      : inputs;
    if (!drawn) throw new Error(PLACE_GONE);
    if (await sendMarked(key, frameId, drawn)) await online(key);
  } catch (error) {
    if (await uncertainSubmission(key, { frame: frameId }, error)) return;
    if (providerBusy(error) || accountRefusedOnSend(error)) {
      await update(key, (j) => stepThrew(j, { frame: frameId }, error, Date.now()));
      return;
    }
    if (isNetworkError(error)) {
      await offline(key, error);
      return;
    }
    await frameFailed(key, frameId, (error as Error).message, mishapOfError(error));
  }
}

const PLACE_PICTURE_FAILED = "Không tạo được ảnh bối cảnh";

async function placeDrawnFor(key: string, job: VideoJob): Promise<VideoJob> {
  if (!job.placeId) return job;
  let made: PictureMade | null;
  try {
    made = await pictureForPlace(job.placeId);
  } catch (error) {
    const passedOn =
      error instanceof UncertainSubmission ||
      isNetworkError(error) ||
      providerBusy(error) ||
      accountRefusedOnSend(error);
    if (passedOn) throw error;
    throw new Error(`${PLACE_PICTURE_FAILED}: ${(error as Error).message}`);
  }
  const saved = await update(key, (j) => withPlaceDrawn(j, made));
  await followPlacePictures();
  return saved ?? job;
}

function withPlaceDrawn(job: VideoJob, made: PictureMade | null): VideoJob {
  if (!job.placePicture) return job;
  const cost = typeof made?.costUsd === "number" ? made.costUsd : undefined;
  const drawn: VideoJob = {
    ...job,
    placePicture: {
      ...job.placePicture,
      made: true,
      ...(cost === undefined ? {} : { costUsd: cost }),
      ...(cost !== undefined && made?.costBilled ? { costBilled: true as const } : {}),
    },
  };
  return cost === undefined
    ? drawn
    : charged(drawn, "still", PLACE_PICTURE_STEP, { usd: cost, billed: Boolean(made?.costBilled) });
}

const placeHasPhotos = (job: VideoJob, all: readonly Asset[]) =>
  Boolean(all.find((a) => a.id === job.placeId)?.images.length);

export async function followPlacePictures(): Promise<void> {
  await ensureLoaded();
  const all = await assets();
  for (const job of [...jobs.values()]) {
    if (!placePictureToMake(job) || !placeHasPhotos(job, all)) continue;
    await update(jobKey(job), (j) => (placePictureToMake(j) ? withPlaceDrawn(j, null) : j));
  }
}

async function pictureFromAnotherVideo(
  key: string,
  job: VideoJob,
  frame: JobFrame,
): Promise<boolean> {
  const busyKey = `${key}|${actionKey({ kind: "frame", frame: frame.id })}`;
  const from = () => sharedPicture(job, frame, [...jobs.values()]);
  if (!mayTakeFromMaterial(job, frame) || !(await reusing(job.seriesId))) {
    actionsHeldUntil.delete(busyKey);
    return false;
  }
  if (from() === "being-filed" && (await takenFromMaterial(key, job, frame))) {
    actionsHeldUntil.delete(busyKey);
    return true;
  }
  return heldForAnotherVideo(
    busyKey,
    from() === "being-made",
    `${job.scriptId}: picture ${frame.keyframe}`,
  );
}

export async function clipFromAnotherVideo(
  key: string,
  job: VideoJob,
  shot: JobShot,
  frame: JobFrame,
): Promise<boolean> {
  const busyKey = `${key}|${actionKey({ kind: "submit-shot", index: shot.index })}`;
  const from = () => sharedClip(job, shot, frame, [...jobs.values()]);
  if (!mayReplayClip(job, shot, frame) || !(await reusing(job.seriesId))) {
    actionsHeldUntil.delete(busyKey);
    return false;
  }
  if (from() === "being-filed" && (await replayedFromMaterial(key, job, shot, frame))) {
    actionsHeldUntil.delete(busyKey);
    return true;
  }
  return heldForAnotherVideo(
    busyKey,
    from() === "being-made",
    `${job.scriptId}: shot ${shot.index + 1}`,
  );
}

async function takenFromMaterial(key: string, job: VideoJob, frame: JobFrame): Promise<boolean> {
  const item = mayTakeFromMaterial(job, frame)
    ? await storedPicture(job, frame.material as string)
    : undefined;
  const patchFrame = patchFrameOf(key, frame.id);
  if (!item) {
    if (frame.materialFile) await patchFrame({ materialFile: undefined });
    return false;
  }
  const file = frameFile(job, frame);
  await placeMaterialFile(job.seriesId, item, join(jobDir(job), file));
  await patchFrame({
    file,
    source: "material",
    materialFile: undefined,
    reuseSavedUsd: item.costUsd ?? 0,
  });
  await recordUse(job.seriesId, item.id, job, nowIso());
  return true;
}

const doneShot = (job: VideoJob, index: number, made: Partial<JobShot>): VideoJob => {
  const done = {
    ...job,
    shots: job.shots.map((s) =>
      s.index === index ? { ...s, ...made, state: "done" as const } : s,
    ),
  };
  return jobPhase(done) === "assemble"
    ? { ...done, phaseStartedAt: nowIso(), assembleProgress: 0 }
    : done;
};

export async function replayedFromMaterial(
  key: string,
  job: VideoJob,
  shot: JobShot,
  frame: JobFrame,
): Promise<boolean> {
  const item =
    mayReplayClip(job, shot, frame) && shot.end !== undefined && shot.start !== undefined
      ? await storedClip(job, frame.material as string, {
          shotSec: shot.end - shot.start,
          newClipSec: shotAskedSec(job, shot),
          motion: plannedMotion(job, shot),
        })
      : undefined;
  if (!item) {
    if (shot.materialClip) {
      await update(key, (j) => ({
        ...j,
        shots: j.shots.map((s) => (s.index === shot.index ? withoutMaterialClip(s) : s)),
      }));
    }
    return false;
  }
  const clip = shotClipFile(job, shot.index);
  await placeMaterialFile(job.seriesId, item, join(jobDir(job), clip));
  const clipSec = await probeSeconds(join(jobDir(job), clip));
  await update(key, (j) =>
    doneShot(j, shot.index, {
      clip,
      clipSec,
      reused: item.id,
      reuseSavedUsd: item.costUsd ?? 0,
      materialClip: undefined,
    }),
  );
  await recordUse(job.seriesId, item.id, job, nowIso());
  return true;
}

function withoutMaterialClip(shot: JobShot): JobShot {
  const { materialClip: _, ...rest } = shot;
  return rest;
}

async function liveFiles(job: VideoJob): Promise<LiveFiles> {
  const ws = await getWorkspace();
  const series = ws.series.find((s) => s.id === job.seriesId);
  const place = placeOfVideo(job, ws.assets);
  const cast = onScreenCast(job.lines, series?.format)
    .map((id) => ws.assets.find((a) => a.id === id))
    .filter((a): a is Asset => Boolean(a));
  const script = job.productIds
    ? undefined
    : (await getBoard(job.sessionId)).scripts.find((s) => s.id === job.scriptId);
  const products = (job.productIds ?? script?.productIds ?? [])
    .map((id) => ws.assets.find((a) => a.id === id))
    .filter((a): a is Asset => Boolean(a));
  return { place, cast, products, dir: jobDir(job) };
}

async function sendFrame(
  job: VideoJob,
  frame: JobFrame,
  inputs: FrameInputs,
): Promise<{ requestId: string; endpoint?: string }> {
  if (planned(job, frame) && frame.kind !== "product") {
    return submitLiveFrame(job, frame, await liveFiles(job));
  }
  return { requestId: await submitFrame(job, frame, inputs) };
}

async function frameFailed(key: string, frameId: string, message: string, kind?: MishapKind) {
  const next = await update(key, (j) => stepReportedFailure(j, { frame: frameId }, message, kind));
  const frame = next?.frames.find((f) => f.id === frameId);
  if (frame?.fallback && !frame.retried)
    console.warn(`[video] keyframe ${frame.keyframe} falls back:`, message);
}

async function productsShownIn(job: VideoJob, frame: JobFrame): Promise<Asset[]> {
  const ids = frameProducts(job, frame);
  if (!ids.length) return [];
  const all = await assets();
  return ids
    .map((id) => all.find((a) => a.id === id))
    .filter((a): a is Asset => Boolean(a && productPhotos(a).length));
}

async function fixtureStill(job: VideoJob, frame: JobFrame): Promise<string | undefined> {
  const all = await assets();
  if (frame.kind === "character") {
    const character = all.find((a) => a.id === frame.characterId);
    const cover = character?.images[0];
    return character && cover ? join(assetDir(character.id), cover.file) : undefined;
  }
  const inputs = await frameInputs(job);
  const image = inputs?.place.images[frame.kind === "wide" ? 0 : 1] ?? inputs?.place.images[0];
  return inputs && image ? join(assetDir(inputs.place.id), image.file) : undefined;
}

async function autoFixWanted(sessionId: string): Promise<boolean> {
  const session = (await getWorkspace()).sessions.find((s) => s.id === sessionId);
  return Boolean(session?.settings?.autoFixPictures);
}

async function drewAgain(key: string, frameId: string, problem: string): Promise<boolean> {
  let drawn = false;
  await update(key, (j) => {
    if (j.status !== "running") return j;
    const next = {
      ...j,
      frames: j.frames.map((f) =>
        f.id === frameId ? stillToDrawAgain(f, problem, frameModelId(j, f)) : f,
      ),
    };
    drawn = redoFits(next, { frame: frameId }, underwayOf(key), clipRatesNow());
    return drawn ? next : j;
  });
  return drawn;
}

export async function runPollFrame(key: string, job: VideoJob, frameId: string) {
  const frame = job.frames.find((f) => f.id === frameId);
  if (!frame?.requestId) return;
  let url = frame.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { frame: frameId }, "still", frame, () =>
      frame.endpoint ? pollLiveFrame(job, frame) : pollFrame(job, frame),
    );
    if (!result) return;
    const outcome = await afterTheDeadline(
      key,
      { frame: frameId },
      "still",
      frame,
      result.state,
      () => cancelFrame(job, frame),
    );
    if (outcome === "watching") return;
    if (outcome) {
      await update(key, (j) =>
        chargedIfStillBilled(
          outcome,
          j,
          "still",
          STEP.frame(frameId),
          frameUsd(j, frame),
          frame.requestId,
        ),
      );
      await frameFailed(key, frameId, timedOutMessage("still"));
      return;
    }
    if (result.state === "pending") return;
    if (result.state === "failed") {
      if (await sentAgainAfterBusyAnswer(key, { frame: frameId }, frame.requestId, result)) return;
      await frameFailed(key, frameId, result.message);
      return;
    }
    url = result.url;
    const { cost } = result;
    await update(key, (j) => ({
      ...charged(j, "still", STEP.frame(frameId), cost, frame.requestId),
      frames: j.frames.map((f) =>
        f.id === frameId ? { ...f, resultUrl: url, costUsd: cost.usd, costBilled: cost.billed } : f,
      ),
    }));
    measuredSince("frame", Date.parse(frame.submittedAt ?? ""));
  }
  const file = frameFile(job, frame);
  const path = join(jobDir(job), file);
  let problem: string | null;
  try {
    await download(url, path, { framePath: await fixtureStill(job, frame) });
    await online(key);
    const check = job.plan
      ? await checkStill(
          frame,
          path,
          job.plan,
          job.sessionId,
          await productsShownIn(job, frame),
          plannedRequestText(job, frame),
        )
      : NO_PROBLEM;
    problem = check.problem;
    const situation = { redone: Boolean(frame.redone), speakerUnseen: Boolean(job.speechReadOnly) };
    const autoFix = await autoFixWanted(job.sessionId);
    if (
      stillVerdict(check, { ...situation, autoFix }) === "draw-again" &&
      (await drewAgain(key, frameId, check.problem ?? ""))
    ) {
      return;
    }
    if (stillVerdict(check, { ...situation, autoFix: false }) === "refuse") {
      await update(key, (j) => ({
        ...j,
        frames: j.frames.map((f) => (f.id === frameId ? stillRefused(f, FACE_STILL_SHOWN) : f)),
      }));
      return;
    }
  } catch (error) {
    await keptResultFailed(key, { frame: frameId }, frame.requestId, error);
    return;
  }
  await update(key, (j) => {
    const done = {
      ...j,
      frames: j.frames.map((f) => {
        if (f.id !== frameId) return f;
        const made = { ...f, file, source: "generated" as const, reuseSavedUsd: undefined };
        return problem ? stillKeptWithFlag(made, problem, frameModelId(j, f)) : made;
      }),
    };
    return jobPhase(done) === "shots" ? { ...done, phaseStartedAt: nowIso() } : done;
  });
}
