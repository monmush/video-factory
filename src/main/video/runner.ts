import { randomUUID } from "node:crypto";
import {
  access,
  constants,
  copyFile,
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { BrowserWindow, dialog } from "electron";
import { jobEvents, jobRemoved } from "../../shared/activity";
import { dueForPacking } from "../../shared/archive";
import {
  type BatchesSeen,
  type BatchOutcome,
  batchNotice,
  watchBatches,
  worthTelling,
} from "../../shared/batch-outcome";
import { BOOKEND_SLOTS, type BookendSlot } from "../../shared/bookends";
import { rejectClip, rejectSegmentClip, swapHeard } from "../../shared/clip-check";
import { copyCarries, stagingCarriesAsIs } from "../../shared/copy-job";
import { seriesPickedModels } from "../../shared/cost/budget";
import {
  mayKeepOverBudget,
  overBudgetRefusal,
  priceWithSpentUsd,
  waitsForBudgetChoice,
} from "../../shared/cost/budget-batch";
import {
  type BudgetStart,
  ceilingOnRelaunch,
  startUnderBudget,
} from "../../shared/cost/budget-start";
import {
  ceilingWait,
  continuedPastCeiling,
  heardWithinCeiling,
  heldAtCeiling,
  heldBeforeGoingOn,
  mayStartSend,
  raisedForWorkByHand,
  redoFits,
  refusedAtCeiling,
  type SendUnderway,
  sendPriceUsd,
  stepOfSend,
  stepPriceUsd,
  stoppedAtCeiling,
  stuckAtCeiling,
  withinCeiling,
} from "../../shared/cost/ceiling";
import {
  type ChargeKind,
  STEP,
  shotChargeKind,
  withCharge,
  withRecordedCharges,
} from "../../shared/cost/charges";
import { tighterLimits } from "../../shared/cost/director-limits";
import {
  frameUsd,
  shotEstimateUsd,
  soundAskUsd,
  stagedToMake,
  withFirstPass,
} from "../../shared/cost/estimate";
import { PLACE_PICTURE_STEP, placePictureToMake } from "../../shared/cost/place-picture-cost";
import { type ResultCost, VOICE_SAMPLE_USD } from "../../shared/cost/rates";
import { segmentChargeKind, segmentStep } from "../../shared/cost/speech-cost";
import { swapEstimateUsd, swapStep } from "../../shared/cost/swap-cost";
import { voiceStep } from "../../shared/cost/voice-cost";
import {
  anchoredDirection,
  type DirectionEntry,
  sameSpokenLines,
  setDirection,
} from "../../shared/direction";
import { withoutCutMarks, withPicked, withSaved } from "../../shared/download";
import {
  editsInPlace,
  failedUnpaid,
  MODELS_KEPT,
  modelsOpen,
  unstarted,
  videoUntouched,
} from "../../shared/edit-in-place";
import { isSpeakerUnseen } from "../../shared/formats";
import type {
  Asset,
  PictureMade,
  Script,
  Series,
  Session,
  TurnChange,
  Workspace,
} from "../../shared/ipc";
import { withWordDraft } from "../../shared/line-words";
import type { LiveDirection } from "../../shared/live-plan";
import { finishedVideo, plannedMotion } from "../../shared/material";
import { withMaterialAvailability } from "../../shared/material-offer";
import {
  type MishapKind,
  mishapOfError,
  NO_MODEL_TAKES_IT,
  NO_SPEECH_HEARD,
  TOO_LONG_TO_SAY,
} from "../../shared/mishaps";
import {
  motionAttempt,
  segmentEstimateUsd,
  segmentPrompt,
  segmentSwapPrompt,
  shotAskedSec,
  speechAttempt,
  withModelsPassedOver,
} from "../../shared/model-requests";
import {
  currentModelId,
  isModelKind,
  type JobModels,
  type ModelKind,
  ownOrSeriesModels,
  type SeriesModels,
} from "../../shared/models";
import {
  answeredByTheServer,
  isNetworkError,
  providerBusy,
  retryDelayMs,
} from "../../shared/net-error";
import { OUTPUT_SIZE } from "../../shared/output-size";
import { paceFor, scriptTargetSec } from "../../shared/pace";
import {
  keepsRunnerBusy,
  makingVideo,
  type PaidWork,
  paidWork,
  type SentRequest,
  sentRequestOf,
  stepKey,
  stepsOut,
  videosBeingMade,
} from "../../shared/paid-work";
import { clocked, restartedClock } from "../../shared/phase-clock";
import { pollTroubleVerdict } from "../../shared/poll-trouble";
import { followProduct } from "../../shared/product-follow";
import { productPhotoFile, productPhotos } from "../../shared/product-photos";
import {
  assertCommitted,
  committedIds,
  NOT_COMMITTED,
  voiceNotReadText,
} from "../../shared/ready-check";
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
} from "../../shared/recut";
import {
  lineRefused,
  refusedLineRefusal,
  refusedLines,
  refusesSending,
} from "../../shared/refused-words";
import {
  type CancelAsked,
  cancelAskedFor,
  downloadFailedMessage,
  type PollAnswer,
  pastDeadline,
  type RequestKind,
  resultLinkGone,
  timedOutMessage,
  unreadableResultMessage,
} from "../../shared/request-deadline";
import {
  attachRecord,
  reconcileJob,
  sendingMarks,
  sendingOf,
  withoutSending,
  withSending,
} from "../../shared/request-reconcile";
import {
  basisFits,
  basisInPlace,
  classifyScriptEdit,
  listFitsPlan,
  type RestageBasis,
} from "../../shared/restage";
import { reworded, rewordedFrom } from "../../shared/reworded";
import { seriesTargetSec } from "../../shared/series-guide";
import {
  hasPlace,
  NO_PLACE,
  PLACE_GONE,
  placeFits,
  placeGone,
  placeNeededButGone,
  placeOfVideo,
  type SeriesPlaces,
  seriesPlaceId,
  seriesPlaces,
  stagedWithoutPlace,
  withPlaceOfOldVideo,
} from "../../shared/series-place";
import {
  mayReplayClip,
  mayTakeFromMaterial,
  sharedClip,
  sharedPicture,
  sharedVoice,
} from "../../shared/shared-material";
import type { ShotList } from "../../shared/shot-list";
import {
  heldSpans,
  holdInserts,
  lineOffsets,
  onScreenCast,
  type ShotPlan,
} from "../../shared/shot-plan";
import { type JobSound, placeLayers, soundToSend } from "../../shared/sound";
import type { JobSegment } from "../../shared/speech";
import { dialogueCuts, isRead, speechCutOff, speechTimeline, wantedSec } from "../../shared/speech";
import { readerModel, readerOf } from "../../shared/speech-reading";
import {
  freeSettle,
  makeableNow,
  type OutdatedReason,
  outdatedReasons,
  readyToMake,
  type StagingStatus,
  stageable,
  stagingOutdated,
  stagingStatus,
  wishesChanged,
} from "../../shared/staging-status";
import { buildAss, wordCues } from "../../shared/subtitles";
import { jobTempo, pickedTempo } from "../../shared/tempo";
import { fieldState } from "../../shared/turn-changes";
import {
  type BatchNames,
  batchFolderName,
  exportableVideos,
  exportPlan,
  freeFileName,
  pickedVideos,
  sameFileName,
} from "../../shared/video-export";
import {
  applyFix,
  type FixChange,
  fixPriceUsd,
  fixScenes,
  fixScope,
  lineWordsDraftable,
  MADE_THE_OLD_WAY,
  restorePrevious,
  retryPriceUsd,
  rewordsRefusedLines,
} from "../../shared/video-fix";
import {
  type AtCeiling,
  actionKey,
  applyLivePlan,
  applyPlan,
  backOnline,
  type DirectorLimits,
  followSeriesModels,
  frameFor,
  frameModelId,
  frameProducts,
  holdsSec,
  type JobAction,
  type JobFrame,
  type JobShot,
  type JobStep,
  jobPhase,
  jobSoundCues,
  jobSoundSource,
  keepModels,
  liveSeconds,
  localWorkFailed,
  madeByProvider,
  migrateJob,
  modelsOf,
  narratorWhoCannotRead,
  newJob,
  nextActions,
  nextAverage,
  onlyRefusedLinesLeft,
  placedOnTimeline,
  plannedFrame,
  refusedWordsHeldBack,
  repaced,
  requestWithdrawn,
  resumeJob,
  resumesOnStart,
  retryNetworkNow,
  retryShot as retryShotState,
  revFile,
  runThrough,
  type StepAverages,
  segmentAnchor,
  segmentHeard,
  sentAgainAfterBusy,
  settle,
  speechChoice,
  spokenLines,
  stepGaveUp,
  stepReportedFailure,
  stepThrew,
  stillModelId,
  stillRefused,
  stillToDrawAgain,
  stopJob,
  type VideoJob,
  waitingForNetwork,
  wentOffline,
  withCancelAsked,
  withDialogue,
  withOwnModel,
  withSpeech,
  withTriedModel,
  withVoicesChosen,
  withVoicesKept,
} from "../../shared/video-job";
import {
  speechAskedSec,
  speechModelToTry,
  speechSide,
  type VideoModel,
  videoModel,
} from "../../shared/video-models";
import {
  PROVIDER_REQUESTS_AT_ONCE,
  pollEveryMs,
  requestsInFlight,
  sendsRequest,
  videoToStart,
  withinBudget,
} from "../../shared/video-queue";
import { packable, SMALL_PICTURES, trimmable } from "../../shared/video-storage";
import {
  type JobVoice,
  type VoiceChoice,
  voiceMade,
  voiceOf,
  voicesNeeded,
  voicesToRecord,
  voiceToSend,
} from "../../shared/voice-step";
import {
  SWAP_MODEL,
  type SwappingSegment,
  swapping,
  type VoiceSwap,
} from "../../shared/voice-swap";
import { pinnedVoiceChoice } from "../../shared/voice-takes";
import {
  characterVoice,
  characterVoiceTraits,
  defaultVoiceText,
  guessVoiceTraits,
} from "../../shared/voices";
import { record, recordDerived } from "../activity";
import { asOutsideWork, asOwnerWork, isOutsideWork } from "../agent/outside-work";
import { followVideoWords, getBoard, onBoardChanged } from "../board";
import { assertRoomFor } from "../disk-space";
import { type Canceller, falCancel, falCancelUnlessStarted, UncertainSubmission } from "../fal";
import { type CancelOutcome, mayStillBeBilled } from "../fal-queue";
import {
  dropUnkeptMaterial,
  fileVideosMade,
  fileWhenMade,
  markVideoKept,
  onMaterialChanged,
  placeMaterialFile,
  recordUse,
} from "../material";
import { assetDir } from "../media";
import { orderAttempts } from "../paid-order";
import { bookendsDir, dataFile, mediaDir, removeStaleTmp, writeJsonAtomic } from "../paths";
import { providerMode } from "../providers";
import { saveFolderForBatch } from "../save-folder";
import { shareFile } from "../share-file";
import { afterPendingChanges, getWorkspace } from "../store";
import { attemptVerdict, openAttemptIds, removeUnreferencedAttempts } from "../submit-attempts";
import { recordTurnChange } from "../turn-record";
import { batchSettled, dockBadge, stayAwakeWhile, watchSleep } from "../unattended";
import { logUsage, openFalRequests } from "../usage";
import {
  cancelVoice,
  downloadVoice,
  pollVoice,
  sampleExists,
  samplePath,
  submitVoice,
  voiceChoice,
} from "../voice-maker";
import { checkStill } from "./checks";
import { clipAddedLettering } from "./clip-check";
import { directJob } from "./director";
import {
  assembleOverDialogue,
  assertFfmpegBeforeAnyPaidStep,
  audible,
  audioPart,
  exactClip,
  frameCount,
  insertSilence,
  integratedLufs,
  joinSpeech,
  mixSoundtrack,
  probeSeconds,
  renderDelivery,
  smallPicture,
  speechShotClip,
  stillClip,
} from "./ffmpeg";
import { onLatest, unchangedSince } from "./latest";
import { rewordRefusedLine } from "./line-rewording";
import { lookPath, lookStill, readLook, saveLook } from "./look";
import {
  availabilityIn,
  reusing,
  stagingMaterial,
  storedClip,
  storedPicture,
} from "./material-staging";
import { choosePlace } from "./place-choice";
import { pictureForPlace } from "./place-picture";
import { soundMaker } from "./sounds";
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
} from "./speech";
import { StagingStopped } from "./staging";
import { groupAsks, joinAsks, type StagingAsk, StagingWaits } from "./staging-waits";
import {
  cancelFrame,
  cancelShot,
  coverFrame,
  download,
  type FrameInputs,
  type LiveFiles,
  pollFrame,
  pollLiveFrame,
  pollMotion,
  type StepPoll,
  submitFrame,
  submitLiveFrame,
  submitMotion,
} from "./steps";
import { FACE_STILL_SHOWN, NO_PROBLEM, stillVerdict } from "./still-people";
import { removePackedEntries, trimVideoFolder } from "./trim";

const JOB_FILE = "job.json";
const AVERAGES_FILE = "video-averages.json";
const TICK_MS = 1000;

const keyOf = (sessionId: string, scriptId: string) => `${sessionId}/${scriptId}`;
const jobKey = (job: VideoJob) => keyOf(job.sessionId, job.scriptId);
export const jobDir = (job: Pick<VideoJob, "seriesId" | "sessionId" | "scriptId">) =>
  join(mediaDir(job.seriesId, job.sessionId), "videos", job.scriptId);
const nowIso = () => new Date().toISOString();

const jobs = new Map<string, VideoJob>();
const busy = new Set<string>();
const lastPoll = new Map<string, number>();
const pollTroubles = new Map<string, number>();
let providerReachedAtMs: number | null = null;
const writes = new Map<string, Promise<unknown>>();
const inProgress = new Map<string, Promise<void>>();
const abandoned = new Map<string, VideoJob>();
let accepting = true;
let timer: NodeJS.Timeout | null = null;
let loaded: Promise<void> | null = null;

const DEFAULT_AVERAGES: Record<"live" | "fixture", StepAverages> = {
  live: { plan: 70, frame: 45, shot: 150, assemble: 20 },
  fixture: { plan: 3, frame: 4, shot: 8, assemble: 5 },
};
let averages: Record<"live" | "fixture", StepAverages> | null = null;

async function loadAverages() {
  try {
    const saved = JSON.parse(await readFile(dataFile(AVERAGES_FILE), "utf8"));
    averages = {
      live: { ...DEFAULT_AVERAGES.live, ...saved.live },
      fixture: { ...DEFAULT_AVERAGES.fixture, ...saved.fixture },
    };
  } catch {
    averages = structuredClone(DEFAULT_AVERAGES);
  }
}

export const currentAverages = (): StepAverages => (averages ?? DEFAULT_AVERAGES)[providerMode()];

let awakeSince = Date.now();

function measuredSince(step: keyof StepAverages, startedMs: number) {
  const spansSleepOrRestart = !(startedMs >= awakeSince);
  const seconds = (Date.now() - startedMs) / 1000;
  if (!averages || spansSleepOrRestart || !(seconds > 0)) return;
  const mode = providerMode();
  averages[mode] = { ...averages[mode], [step]: nextAverage(averages[mode][step], seconds) };
  void writeJsonAtomic(dataFile(AVERAGES_FILE), averages).catch(() => undefined);
}

function emit(job: VideoJob) {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("video:job", { job, averages: currentAverages() });
  }
  noticeMaking();
}

let makingShown = "{}";

let batchesSeen: BatchesSeen = {};
let ordered: Record<string, readonly string[]> = {};

export function noteOrdered(sessionId: string, scriptIds: readonly string[]) {
  const { [sessionId]: _, ...others } = ordered;
  ordered = scriptIds.length ? { ...others, [sessionId]: scriptIds } : others;
  noticeMaking();
}

function noticeMaking() {
  const counts = videosBeingMadeNow();
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  stayAwakeWhile(isStaging() || [...jobs.values()].some(keepsRunnerBusy));
  const shown = JSON.stringify(counts);
  const changed = shown !== makingShown;
  if (changed) dockBadge(total);
  tellSettledBatches();
  if (!changed) return;
  makingShown = shown;
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send("video:making", counts);
}

const batchSettledListeners = new Set<(sessionId: string) => void>();

export function onBatchSettled(listener: (sessionId: string) => void): () => void {
  batchSettledListeners.add(listener);
  return () => batchSettledListeners.delete(listener);
}

function tellSettledBatches() {
  const watched = watchBatches(batchesSeen, [...jobs.values()], ordered);
  batchesSeen = watched.seen;
  for (const { sessionId } of watched.settled) {
    for (const listener of batchSettledListeners) listener(sessionId);
  }
  for (const outcome of watched.settled.filter(worthTelling)) void tell(outcome);
}

async function tell(outcome: BatchOutcome) {
  const session = (await getWorkspace()).sessions.find((s) => s.id === outcome.sessionId);
  if (session) batchSettled(batchNotice(outcome, session.name), session.id);
}

export const videosBeingMadeNow = () => videosBeingMade([...jobs.values()]);

export const paidWorkNow = (): PaidWork => paidWork([...jobs.values()]);

export async function paidWorkOf(sessionIds: readonly string[]): Promise<PaidWork> {
  await ensureLoaded();
  return paidWork([...jobs.values()].filter((job) => sessionIds.includes(job.sessionId)));
}

async function update(key: string, change: (job: VideoJob) => VideoJob): Promise<VideoJob | null> {
  const current = jobs.get(key);
  if (!current) {
    const left = abandoned.get(key);
    if (left) abandoned.set(key, change(left));
    return null;
  }
  const next = clocked(current, settle({ ...change(current), updatedAt: nowIso() }), Date.now());
  jobs.set(key, next);
  fileWhenMade(current, next, jobDir(next));
  if (trimmable(next) && !trimmable(current)) awaitingTrim.add(key);
  recordDerived(() => jobEvents(current, next));
  await save(key, next);
  trimOnceSaved(key, next);
  emit(next);
  schedule();
  return next;
}

const awaitingTrim = new Set<string>();

function trimOnceSaved(key: string, saved: VideoJob) {
  const stillSaved = () => jobs.get(key) === saved;
  if (!awaitingTrim.has(key) || !stillSaved() || !trimmable(saved)) return;
  void trimVideoFolder(jobDir(saved), saved, stillSaved)
    .then(() => {
      if (stillSaved()) awaitingTrim.delete(key);
    })
    .catch((error) => console.error("[storage] could not trim a finished video", error));
}

export async function trimFinishedVideos(): Promise<{ videos: number; bytes: number }> {
  await ensureLoaded();
  let videos = 0;
  let bytes = 0;
  for (const [key, job] of [...jobs]) {
    if (!trimmable(job)) continue;
    const removed = await trimVideoFolder(jobDir(job), job, () => jobs.get(key) === job);
    if (removed > 0) videos += 1;
    bytes += removed;
  }
  return { videos, bytes };
}

const atWork = (key: string, job: VideoJob) =>
  makingVideo(job) || Boolean(job.planning) || Boolean(job.recut) || stagings.has(key);

export async function makingVideosIn(sessionId: string): Promise<boolean> {
  await ensureLoaded();
  return [...jobs].some(([key, job]) => job.sessionId === sessionId && atWork(key, job));
}

export const makingVideosInSeries = (seriesId: string) =>
  [...jobs].some(([key, job]) => job.seriesId === seriesId && atWork(key, job));

async function finalOnDisk(job: VideoJob): Promise<boolean> {
  if (!job.final) return false;
  const info = await stat(join(jobDir(job), job.final)).catch(() => null);
  return Boolean(info?.isFile() && info.size > 0);
}

const fileExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function madeSmallPictures(job: VideoJob): Promise<boolean> {
  const dir = jobDir(job);
  const files = [...new Set(job.frames.flatMap((f) => (f.file ? [f.file] : [])))];
  try {
    await mkdir(join(dir, SMALL_PICTURES), { recursive: true });
    for (const file of files) {
      if (!(await fileExists(join(dir, file)))) continue;
      await smallPicture(join(dir, file), join(dir, SMALL_PICTURES, `${file}.jpg`));
    }
    return true;
  } catch (error) {
    console.error(`[storage] could not make small pictures for ${job.scriptId}`, error);
    return false;
  }
}

type ArchivedSession = Pick<Session, "id" | "seriesId" | "archivedAt">;

const archivedSince = (ws: Workspace, session: ArchivedSession) =>
  ws.sessions.some((s) => s.id === session.id && s.archivedAt === session.archivedAt);

function recordPacked(
  key: string,
  job: VideoJob,
  session: ArchivedSession,
): Promise<VideoJob | null> {
  return afterPendingChanges(async (ws) => {
    if (!archivedSince(ws, session)) return null;
    const after = await update(key, (j) =>
      j === job && packable(j) ? { ...j, packedAt: nowIso(), previous: undefined } : j,
    );
    return after?.packedAt ? after : null;
  });
}

const removePacked = (key: string, job: VideoJob) =>
  removePackedEntries(jobDir(job), job, () => jobs.get(key) === job);

async function packVideo(key: string, session: ArchivedSession): Promise<number | null> {
  const job = jobs.get(key);
  if (!job || !packable(job)) return null;
  if (!(await finalOnDisk(job)) || !(await madeSmallPictures(job))) return null;
  const packed = await recordPacked(key, job, session);
  return packed ? removePacked(key, packed) : null;
}

async function packSession(session: ArchivedSession): Promise<{ videos: number; bytes: number }> {
  let videos = 0;
  let bytes = 0;
  const keys = [...jobs].filter(([, job]) => job.sessionId === session.id).map(([key]) => key);
  for (const key of keys) {
    const removed = await packVideo(key, session);
    if (removed === null) continue;
    videos += 1;
    bytes += removed;
  }
  return { videos, bytes };
}

async function removeLeftoversOfPackedVideos(): Promise<number> {
  let bytes = 0;
  for (const [key, job] of [...jobs]) if (job.packedAt) bytes += await removePacked(key, job);
  return bytes;
}

const packedAndNeverSavedIn = (seriesId: string, sessionIds: ReadonlySet<string>) => () =>
  makingVideosInSeries(seriesId)
    ? []
    : [...jobs.values()].filter((j) => sessionIds.has(j.sessionId) && j.packedAt && !j.savedAt);

async function dropMaterialOfPackedVideos(due: readonly ArchivedSession[]): Promise<void> {
  for (const seriesId of new Set(due.map((s) => s.seriesId))) {
    const sessionIds = new Set(due.filter((s) => s.seriesId === seriesId).map((s) => s.id));
    await dropUnkeptMaterial(seriesId, packedAndNeverSavedIn(seriesId, sessionIds));
  }
}

export async function packArchivedVideos(
  now = Date.now(),
): Promise<{ videos: number; bytes: number }> {
  await ensureLoaded();
  let videos = 0;
  let bytes = await removeLeftoversOfPackedVideos();
  const due = (await getWorkspace()).sessions.filter((s) => dueForPacking(s, now));
  for (const session of due) {
    const result = await packSession(session);
    videos += result.videos;
    bytes += result.bytes;
  }
  await dropMaterialOfPackedVideos(due);
  return { videos, bytes };
}

function save(key: string, job: VideoJob): Promise<unknown> {
  const write = (writes.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() =>
      jobs.has(key) ? writeJsonAtomic(join(jobDir(job), JOB_FILE), jobs.get(key)) : null,
    );
  writes.set(key, write);
  return write;
}

interface LoadedJob {
  job: VideoJob;
  folder: string;
  changed: boolean;
}

async function readJobs(ws: Workspace): Promise<LoadedJob[]> {
  const open = await openFalRequests();
  const uncertain = await openAttemptIds().catch((error: unknown) => {
    console.warn("[video] could not read the attempt files; every mark is kept:", error);
    return null;
  });
  const seriesOf = (seriesId: string) => ws.series.find((s) => s.id === seriesId);
  const read: LoadedJob[] = [];
  for (const session of ws.sessions) {
    const dir = join(mediaDir(session.seriesId, session.id), "videos");
    const names = await readdir(dir).catch(() => [] as string[]);
    for (const name of names) {
      const folder = join(dir, name);
      await removeStaleTmp(folder);
      let raw: string;
      try {
        raw = await readFile(join(folder, JOB_FILE), "utf8");
      } catch {
        continue;
      }
      try {
        const migrated = migrateJob(JSON.parse(raw));
        const series = seriesOf(migrated.seriesId);
        const job = restartedClock(
          followSeriesModels(
            withRecordedCharges(migrated),
            series ? seriesPickedModels(series) : undefined,
          ),
          Date.now(),
        );
        delete job.planning;
        delete job.planningSteps;
        const pinned = withPlaceOfOldVideo(job, seriesPlaceId(series, ws.assets));
        const found = reconcileJob(pinned, open, uncertain ?? new Set(sendingMarks(pinned)));
        if (found.attached.length) {
          console.log(`[video] ${name}: attached ${found.attached.join(", ")}`);
        }
        read.push({ job: found.job, folder, changed: found.job !== job });
      } catch (error) {
        console.warn(`[video] could not read ${name}/${JOB_FILE}:`, (error as Error).message);
      }
    }
  }
  return read;
}

const plannedAndUnfinished = (job: VideoJob) => Boolean(job.plan) && !finishedVideo(job);

async function availabilityOnLoad(
  seriesId: string,
  assets: readonly Asset[],
): Promise<(job: VideoJob) => VideoJob> {
  try {
    return await availabilityIn(seriesId);
  } catch (error) {
    console.error(`[material] could not read Tư liệu of ${seriesId}; no links kept`, error);
    return (job) => withMaterialAvailability(job, { items: [], assets });
  }
}

async function withStoreAsItIs(read: LoadedJob[], assets: readonly Asset[]): Promise<LoadedJob[]> {
  const following = read.filter(({ job }) => plannedAndUnfinished(job));
  const available = new Map<string, (job: VideoJob) => VideoJob>();
  for (const seriesId of new Set(following.map(({ job }) => job.seriesId))) {
    available.set(seriesId, await availabilityOnLoad(seriesId, assets));
  }
  return read.map((loaded) => {
    const follow = plannedAndUnfinished(loaded.job)
      ? available.get(loaded.job.seriesId)
      : undefined;
    const job = follow ? follow(loaded.job) : loaded.job;
    return job === loaded.job ? loaded : { ...loaded, job, changed: true };
  });
}

async function loadAll(): Promise<void> {
  await loadAverages();
  const ws = await getWorkspace();
  const read = await readJobs(ws);
  await fileVideosMade(read.filter(({ job }) => !finishedVideo(job)));
  const loadedJobs = await withStoreAsItIs(read, ws.assets);
  for (const { job } of loadedJobs) jobs.set(jobKey(job), job);
  await removeAttemptsNoOneNeeds();
  for (const { job } of loadedJobs.filter(({ changed }) => changed)) {
    save(jobKey(job), job).catch((error) =>
      console.error(`[video] ${jobKey(job)}: could not save after loading`, error),
    );
  }
  void fileVideosMade(loadedJobs.filter(({ job }) => finishedVideo(job)));
}

async function removeAttemptsNoOneNeeds(): Promise<void> {
  try {
    const referenced = new Set([
      ...[...jobs.values()].flatMap(sendingMarks),
      ...(await orderAttempts()),
    ]);
    await removeUnreferencedAttempts(referenced, Date.now());
  } catch (error) {
    console.warn("[video] could not tidy the attempt files:", (error as Error).message);
  }
}

function ensureLoaded() {
  loaded ??= loadAll();
  return loaded;
}

export async function startRunner(): Promise<void> {
  unwatchMaterial ??= onMaterialChanged((seriesId) => {
    void followMaterial(seriesId).catch((error) =>
      console.error("[material] could not follow the store", error),
    );
  });
  await ensureLoaded();
  for (const seriesId of new Set([...jobs.values()].map((job) => job.seriesId))) {
    await noStopOnceLookKept(seriesId).catch((error) =>
      console.error("[video] could not read the series look", error),
    );
  }
  void followVoices().catch((error) => console.error("[video] could not follow voices", error));
  void scriptsFollowTheirVideos();
  const resumed = [...jobs.values()].filter(resumesOnStart);
  if (resumed.length) console.log(`[video] resuming ${resumed.length} job(s)`);
  await ceilingsOnRelaunch(resumed);
  timer ??= setInterval(pump, TICK_MS);
  unwatchBoard ??= onBoardChanged((sessionId, board) => {
    void syncScripts(sessionId, board.scripts);
  });
  watchSleep(() => {
    void wokeUp().catch((error) => console.error("[video] could not resume after sleep", error));
  });
  schedule();
  noticeMaking();
}

async function ceilingsOnRelaunch(resumed: readonly VideoJob[]) {
  const ws = await getWorkspace();
  for (const job of resumed) {
    const budgetUsd = ws.series.find((s) => s.id === job.seriesId)?.budget?.usd;
    if (budgetUsd !== undefined && job.ceilingUsd === undefined) {
      await update(jobKey(job), (current) => ceilingOnRelaunch(current, budgetUsd));
    }
  }
}

async function wokeUp() {
  awakeSince = Date.now();
  for (const [key, job] of [...jobs]) {
    if (job.offline) await update(key, (j) => retryNetworkNow(j, Date.now()));
  }
  lastPoll.clear();
  schedule();
}

let unwatchBoard: (() => void) | null = null;
let unwatchMaterial: (() => void) | null = null;

export function stopRunner() {
  if (timer) clearInterval(timer);
  timer = null;
  unwatchBoard?.();
  unwatchBoard = null;
  unwatchMaterial?.();
  unwatchMaterial = null;
}

const stagedNotStarted = (job: VideoJob) => Boolean(job.plan) && unstarted(job);

export async function followMaterial(seriesId: string): Promise<void> {
  const available = await availabilityIn(seriesId);
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || !stagedNotStarted(job) || available(job) === job) continue;
    await update(jobKey(job), (j) => (stagedNotStarted(j) ? available(j) : j));
  }
}

export async function setFreshPicture(
  sessionId: string,
  scriptId: string,
  frameId: string,
  fresh: boolean,
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const job = jobs.get(key);
  if (!job || !stagedNotStarted(job)) throw new Error("Video đã bắt đầu tạo");
  if (!job.frames.some((f) => f.id === frameId && f.material)) {
    throw new Error("Không tìm thấy khung hình này");
  }
  const available = await availabilityIn(job.seriesId);
  await update(key, (j) =>
    stagedNotStarted(j)
      ? available({
          ...j,
          frames: j.frames.map((f) => (f.id === frameId ? freshOrNot(f, fresh) : f)),
        })
      : j,
  );
  return null;
}

function freshOrNot(frame: JobFrame, fresh: boolean): JobFrame {
  if (fresh) return { ...frame, fresh: true };
  const { fresh: _, ...rest } = frame;
  return rest;
}

const settledWithin = (ms: number, work: readonly (Promise<unknown> | undefined)[]) =>
  new Promise<void>((resolve) => {
    const late = setTimeout(resolve, ms);
    void Promise.allSettled(work).then(() => {
      clearTimeout(late);
      resolve();
    });
  });

function stopStartingWork() {
  accepting = false;
  stopRunner();
}

export async function finishRunner(withinMs: number): Promise<void> {
  stopStartingWork();
  const deadline = Date.now() + withinMs;
  await settledWithin(withinMs, [...inProgress.values()]);
  await settledWithin(Math.max(0, deadline - Date.now()), [...writes.values()]);
}

export async function flushRunner(withinMs: number): Promise<void> {
  stopStartingWork();
  await settledWithin(withinMs, [...writes.values()]);
}

export const isMakingVideo = () => [...jobs.values()].some((job) => job.status === "running");

let scheduled = false;
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    asOwnerWork(pump);
  }, 50);
}

export async function jobsInSeries(seriesId: string): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()].filter((j) => j.seriesId === seriesId);
}

export async function allJobs(): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()];
}

export async function jobsFor(sessionId: string): Promise<VideoJob[]> {
  await ensureLoaded();
  return [...jobs.values()].filter((j) => j.sessionId === sessionId);
}

interface StagingHold {
  holders: number;
  asked: Map<string, StagingAsk>;
}

const stagingHolds = new Map<string, StagingHold>();

const askedNow = (again: boolean): StagingAsk => ({ again, outside: isOutsideWork() });

function stageAs(sessionId: string, scriptIds: string[], ask: StagingAsk): Promise<null> {
  const run = () => stage(sessionId, scriptIds, ask.again);
  return ask.outside ? asOutsideWork(run) : asOwnerWork(run);
}

export function holdStaging(sessionId: string): () => void {
  const hold = stagingHolds.get(sessionId) ?? { holders: 0, asked: new Map() };
  hold.holders += 1;
  stagingHolds.set(sessionId, hold);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hold.holders -= 1;
    if (hold.holders > 0) return;
    stagingHolds.delete(sessionId);
    for (const { ids, ask } of groupAsks(hold.asked)) {
      void stageAs(sessionId, ids, ask).catch(logStaging);
    }
  };
}

export async function assertHasPlace(sessionId: string): Promise<void> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  if (!hasPlace(series, ws.assets)) throw new Error(NO_PLACE);
}

export async function askToStage(
  sessionId: string,
  scriptIds: string[],
  again = false,
): Promise<void> {
  if (scriptIds.length) await assertHasPlace(sessionId);
  const hold = stagingHolds.get(sessionId);
  if (!hold) {
    await stage(sessionId, scriptIds, again);
    return;
  }
  for (const id of scriptIds) hold.asked.set(id, joinAsks(hold.asked.get(id), askedNow(again)));
}

const logStaging = (error: unknown) =>
  console.warn("[video] staging:", error instanceof Error ? error.message : String(error));

async function createJob(
  sessionId: string,
  scriptId: string,
  test = false,
  status?: "idle",
  direction?: DirectionEntry[],
  replaces: (current: VideoJob | undefined) => boolean = (current) => !current,
  carried: Pick<
    VideoJob,
    "restageFrom" | "rewordedFrom" | "ownModels" | "budgetLimits" | "fitToBudget"
  > = {},
): Promise<VideoJob> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  const board = await getBoard(sessionId);
  const script = board.scripts.find((s) => s.id === scriptId && !s.deletedAt);
  if (!committedIds(session, board.scripts).includes(scriptId)) {
    if (status !== "idle") throw new Error(NOT_COMMITTED);
    if (script && script.status !== "ready") {
      throw new Error("Kịch bản đang được viết, thử lại sau");
    }
  }
  if (!script) throw new Error("Không tìm thấy kịch bản");
  const series = ws.series.find((s) => s.id === session.seriesId);
  const ownModels = carried.ownModels ?? jobs.get(keyOf(sessionId, scriptId))?.ownModels;
  const places = seriesPlaces(series, ws.assets);
  const restageFrom = basisInPlace(carried.restageFrom, places);
  const kept = keptPlace(places, restageFrom, jobs.get(keyOf(sessionId, scriptId)));
  const placeId = kept ?? places.reference;
  const job = newJob({
    sessionId,
    seriesId: session.seriesId,
    scriptId,
    title: script.title,
    lines: script.lines,
    pace: paceFor(
      spokenLines(script.lines),
      scriptTargetSec(script, seriesTargetSec(series ?? {})),
    ),
    useEnvironment: placeId !== null,
    placeId: placeId ?? undefined,
    models: ownOrSeriesModels(series ? seriesPickedModels(series) : undefined, ownModels),
    speechReadOnly: isSpeakerUnseen(series?.format),
    now: nowIso(),
  });
  if (ownModels) job.ownModels = ownModels;
  if (kept) job.placeChosen = true;
  if (job.lines.length === 0) throw new Error("Kịch bản không có lời thoại");
  if (status) job.status = status;
  job.productIds = [...script.productIds];
  if (direction?.length) job.direction = direction;
  if (restageFrom) job.restageFrom = restageFrom;
  if (carried.rewordedFrom) job.rewordedFrom = carried.rewordedFrom;
  if (carried.budgetLimits) job.budgetLimits = carried.budgetLimits;
  if (carried.fitToBudget) job.fitToBudget = true;
  if (test && !(await readLook(job.seriesId))) job.pause = true;
  await mkdir(jobDir(job), { recursive: true });
  const key = jobKey(job);
  const current = jobs.get(key);
  if (!replaces(current)) throw new JobInUse();
  if (current?.oldFiles) {
    job.oldFiles = true;
    job.rev = current.rev;
  }
  jobs.set(key, job);
  recordDerived(() => jobEvents(current ?? null, job));
  await save(key, job);
  emit(job);
  return job;
}

function keptPlace(
  places: SeriesPlaces,
  basis: RestageBasis | undefined,
  current: VideoJob | undefined,
): string | undefined {
  if (!places.pool) return undefined;
  if (basis) return basis.placeId;
  return current?.placeChosen && current.useEnvironment && placeFits(current.placeId, places)
    ? current.placeId
    : undefined;
}

class JobInUse extends Error {
  constructor() {
    super("Video đã bắt đầu tạo");
  }
}

const freeToReplace = (current: VideoJob | undefined) =>
  !current || unstarted(current) || failedUnpaid(current);

async function boardNow(sessionId: string) {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  const board = await getBoard(sessionId);
  const find = (id: string) => board.scripts.find((s) => s.id === id && !s.deletedAt);
  return { ws, session, series, board, find, places: seriesPlaces(series, ws.assets) };
}

const STAGING_BEHIND = "Dàn dựng chưa theo thay đổi mới";
const NOT_STAGED = "Chưa dàn dựng";
const WAITS_AT_CEILING = "Video đang chờ ở trần ngân sách: chọn Tiếp tục hoặc Dừng";

function assertStagedToMake(
  job: VideoJob | undefined,
  script: Script | undefined,
  places: SeriesPlaces,
) {
  if (job?.dubbed) throw new Error(MADE_THE_OLD_WAY);
  if (job && !videoUntouched(job)) return;
  if (!stagedToMake(job) || !script) throw new Error(NOT_STAGED);
  if (!readyToMake(job, script, places)) throw new Error(STAGING_BEHIND);
}

export async function start(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await committedOrThrow(sessionId, scriptId);
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current?.planning) throw new Error("Đang lên dàn dựng");
  if (current?.offline && (current.status === "running" || current.status === "waiting")) {
    await update(key, (job) => retryNetworkNow(job, Date.now()));
    return null;
  }
  assertNotOnlyRefusedLines(current);
  const { find, series, places } = await boardNow(sessionId);
  const script = find(scriptId);
  assertStagedToMake(current, script, places);
  assertWithinBudget(current, series);
  if (current?.atCeiling) throw new Error(WAITS_AT_CEILING);
  if (current?.status !== "running" && current?.status !== "waiting") await assertRoomFor(1);
  const available = current ? await availabilityIn(current.seriesId) : (j: VideoJob) => j;
  const all = await assets();
  if (current && !videoUntouched(current) && placeNeededButGone(current, all)) {
    throw new Error(PLACE_GONE);
  }
  const voiced = current ? await voiceChoicesOf(current, all) : [];
  if (current) {
    const unread = narrationUnreadText(withVoicesChosen(available(current), voiced), all);
    if (unread) throw new Error(unread);
  }
  let overBudget = null as VideoJob | null;
  const behind = await inCurrentPlace(sessionId, async (placeNow) => {
    let refused = false;
    await update(key, (job) => {
      if (videoUntouched(job) && !(script && readyToMake(job, script, placeNow))) {
        refused = true;
        return job;
      }
      const priced = withVoicesChosen(available(job), voiced);
      const decision = spendingStarts(priced, series, nowIso());
      if (decision.kind === "over-budget") {
        overBudget = priced;
        return job;
      }
      if (decision.kind === "held") return decision.job;
      return resumeJob(decision.job, nowIso());
    });
    return refused;
  });
  if (behind) throw new Error(STAGING_BEHIND);
  if (overBudget && series?.budget) throw overBudgetError(overBudget, series, series.budget.usd);
  return null;
}

const overBudgetError = (job: VideoJob, series: Series, budgetUsd: number) =>
  new Error(overBudgetRefusal(followSeriesModels(job, seriesPickedModels(series)), budgetUsd));

function assertWithinBudget(job: VideoJob | undefined, series: Series | undefined) {
  if (!job || !series?.budget) return;
  if (spendingStarts(job, series, nowIso()).kind !== "over-budget") return;
  throw overBudgetError(job, series, series.budget.usd);
}

function assertNotOnlyRefusedLines(job: VideoJob | undefined) {
  const refused = job && onlyRefusedLinesLeft(job) ? refusedLines(job)[0] : undefined;
  if (refused) throw new Error(refusedLineRefusal(refused));
}

const seriesPlaceIn = (ws: Workspace, sessionId: string) =>
  seriesPlaces(
    ws.series.find((s) => s.id === ws.sessions.find((x) => x.id === sessionId)?.seriesId),
    ws.assets,
  );

const inCurrentPlace = <T>(sessionId: string, work: (places: SeriesPlaces) => Promise<T>) =>
  afterPendingChanges((ws) => work(seriesPlaceIn(ws, sessionId)));

function narrationUnreadText(job: VideoJob, all: readonly Asset[]): string | null {
  const id = narratorWhoCannotRead(job);
  return id ? voiceNotReadText(all.find((a) => a.id === id)?.name ?? "?") : null;
}

function spendingStarts(job: VideoJob, series: Series | undefined, now: string): BudgetStart {
  const ready = followSeriesModels(job, series ? seriesPickedModels(series) : undefined);
  const first = ready.status === "idle" ? withFirstPass(ready, now) : ready;
  return startUnderBudget(first, series?.budget?.usd);
}

function charged(
  job: VideoJob,
  kind: ChargeKind,
  step: string,
  cost: Pick<ResultCost, "usd" | "billed">,
  requestId?: string,
): VideoJob {
  if (cost.usd === null) return job;
  return withCharge(job, {
    at: nowIso(),
    kind,
    step,
    usd: cost.usd,
    billed: cost.billed,
    ...(requestId ? { requestId } : {}),
  });
}

const endedPastTheDeadline = (
  outcome: CancelOutcome,
  job: VideoJob,
  step: { segment: string } | { swap: string },
) =>
  mayStillBeBilled(outcome)
    ? stepGaveUp(job, step, timedOutMessage("clip"))
    : stepReportedFailure(job, step, timedOutMessage("clip"));

const chargedIfStillBilled = (
  outcome: CancelOutcome,
  job: VideoJob,
  kind: ChargeKind,
  step: string,
  usd: number | null,
  requestId: string | undefined,
) =>
  mayStillBeBilled(outcome) ? charged(job, kind, step, { usd, billed: false }, requestId) : job;

export async function followModels(seriesId: string): Promise<void> {
  await ensureLoaded();
  const series = (await getWorkspace()).series.find((s) => s.id === seriesId);
  const picked = series ? seriesPickedModels(series) : undefined;
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || followSeriesModels(job, picked) === job) continue;
    await update(jobKey(job), (j) => followSeriesModels(j, picked));
  }
}

export async function pickModel(
  sessionId: string,
  scriptId: string,
  kind: ModelKind,
  id: string | null,
): Promise<null> {
  if (!isModelKind(kind)) throw new Error("Unknown model kind");
  const chosen = id === null ? null : currentModelId(kind, id);
  if (chosen === undefined) throw new Error("Không tìm thấy mô hình này");
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current && !modelsOpen(current)) throw new Error(MODELS_KEPT);
  if (!current) await createJob(sessionId, scriptId, true, "idle");
  const picked = await seriesModelsOf(key);
  await update(key, (job) => (modelsOpen(job) ? withOwnModel(job, kind, chosen, picked) : job));
  return null;
}

export async function modelsOfStartedVideo(
  sessionId: string,
  scriptId: string,
): Promise<JobModels> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job || job.status === "idle") throw new Error("Video này chưa bắt đầu tạo");
  if (job.dubbed) throw new Error(MADE_THE_OLD_WAY);
  return modelsOf(job);
}

export async function carryToCopy(
  sessionId: string,
  sourceId: string,
  copyId: string,
  ownModels?: SeriesModels,
): Promise<void> {
  await ensureLoaded();
  const { find, places } = await boardNow(sessionId);
  const copy = find(copyId);
  const source = jobs.get(keyOf(sessionId, sourceId));
  if (!copy) return;
  const basis =
    source?.plan && !source.planning && places.reference !== null
      ? await restageBasis(source, copy, places)
      : undefined;
  const carried = copyCarries(source, copy.lines, basis, ownModels);
  if (!carried) return;
  const made = await createJob(sessionId, copyId, true, "idle", carried.direction, freeToReplace, {
    restageFrom: carried.restageFrom,
    ownModels: carried.ownModels,
  });
  const key = keyOf(sessionId, copyId);
  if (ownModels) {
    if (made.restageFrom) await beginStaging(key);
    return;
  }
  if (source && stagingCarriesAsIs(source, copy, places, modelsOf(made))) {
    await carryStaging(key, made, source);
  }
}

async function carryStaging(key: string, copy: VideoJob, source: VideoJob): Promise<void> {
  if (!source.plan) return;
  await shareIfThere(join(jobDir(source), "shot-list.json"), join(jobDir(copy), "shot-list.json"));
  const all = await assets();
  await update(key, (j) =>
    j.createdAt === copy.createdAt && source.placeId
      ? withPlacePicture({ ...j, placeId: source.placeId, placeChosen: true }, all)
      : j,
  );
  await settleStaged(key, copy, source.plan, source.live);
  await followVoicesOf(key, await assets());
  await noteOverBudget(key, "after-staging");
  tellStagingSettled(copy.sessionId);
}

async function shareIfThere(from: string, to: string): Promise<void> {
  try {
    await shareFile(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

const stagings = new Map<string, AbortController>();
const stagingWaits = new StagingWaits();
const stagingSettledListeners = new Set<(sessionId: string) => void>();

export function onStagingSettled(listener: (sessionId: string) => void): () => void {
  stagingSettledListeners.add(listener);
  return () => stagingSettledListeners.delete(listener);
}

function tellStagingSettled(sessionId: string) {
  for (const listener of stagingSettledListeners) listener(sessionId);
}

function stageWhatWaited(key: string, sessionId: string, scriptId: string) {
  if (stagings.has(key) || preparing.has(key)) return;
  const waited = stagingWaits.take(key);
  if (waited) void stageAs(sessionId, [scriptId], waited).catch(logStaging);
}

export const isStaging = () => stagings.size > 0;
const preparing = new Set<string>();

export function stagingInFlight(sessionId: string, scriptId: string): boolean {
  const key = keyOf(sessionId, scriptId);
  return (
    stagings.has(key) ||
    preparing.has(key) ||
    stagingWaits.has(key) ||
    Boolean(stagingHolds.get(sessionId)?.asked.has(scriptId))
  );
}

async function beginStaging(key: string): Promise<void> {
  const job = jobs.get(key);
  if (!job || job.plan || job.planning || job.status !== "idle" || stagings.has(key)) return;
  const staging = new AbortController();
  stagings.set(key, staging);
  let planning: VideoJob | null;
  try {
    planning = await update(key, (j) => ({ ...j, planning: true }));
  } catch (error) {
    stagings.delete(key);
    noticeMaking();
    throw error;
  }
  void finishStaging(key, planning, staging)
    .catch(logStaging)
    .finally(() => {
      stageWhatWaited(key, job.sessionId, job.scriptId);
      tellStagingSettled(job.sessionId);
    });
}

async function finishStaging(key: string, planning: VideoJob | null, staging: AbortController) {
  try {
    if (planning) await runPlan(key, planning, staging.signal);
  } finally {
    if (stagings.get(key) === staging) stagings.delete(key);
    noticeMaking();
    await update(key, (j) => {
      const { planning: _, planningSteps: __, ...rest } = j;
      return rest;
    });
  }
  if (planning) await syncScripts(planning.sessionId, (await getBoard(planning.sessionId)).scripts);
  await followVoicesOf(key, await assets());
  if (planning) await noteOverBudget(key, "after-staging");
}

export async function stage(sessionId: string, scriptIds: string[], again = false): Promise<null> {
  if (!scriptIds.length) return null;
  await ensureLoaded();
  await assertHasPlace(sessionId);
  const { find, places } = await boardNow(sessionId);
  for (const scriptId of new Set(scriptIds)) {
    const key = keyOf(sessionId, scriptId);
    const script = find(scriptId);
    if (!script) continue;
    if (preparing.has(key) || stagings.has(key)) {
      stagingWaits.ask(key, askedNow(again));
      continue;
    }
    const job = jobs.get(key);
    const status = stagingStatus(job, script, places);
    if (!stageable(script) || status === "started" || status === "staging") continue;
    if (status === "ready" && !again) continue;
    preparing.add(key);
    try {
      const fit = fitAsked.get(key);
      try {
        await onLatest(
          () => jobs.get(key),
          (seen) =>
            jobForStaging(
              sessionId,
              script,
              seen,
              stagingStatus(seen, script, places) === "ready",
              places,
              fit,
            ),
        );
      } finally {
        if (fitAsked.get(key) === fit) fitAsked.delete(key);
      }
      await beginStaging(key);
    } catch (error) {
      if (!(error instanceof JobInUse)) logStaging(error);
    } finally {
      preparing.delete(key);
      stageWhatWaited(key, sessionId, scriptId);
    }
  }
  return null;
}

async function jobForStaging(
  sessionId: string,
  script: Script,
  job: VideoJob | undefined,
  fromScratch: boolean,
  places: SeriesPlaces,
  fit: FitAsked | undefined,
) {
  const direction = anchoredDirection(job?.direction, script.lines);
  const replaces = unchangedSince(job, freeToReplace);
  const fitCarried = fit ? { fitToBudget: true as const, ...fit } : {};
  if (!job || fromScratch || stagedWithoutPlace(job)) {
    await createJob(sessionId, script.id, true, "idle", direction, replaces, fitCarried);
    return;
  }
  const restageFrom = wishesChanged(job, direction)
    ? undefined
    : await restageBasis(job, script, places);
  const wordsChanged = !sameSpokenLines(job.lines, script.lines);
  const rewordedBasis = wordsChanged
    ? rewordedFrom(job, direction)
    : job.plan
      ? undefined
      : job.rewordedFrom;
  await createJob(sessionId, script.id, true, "idle", direction, replaces, {
    restageFrom,
    rewordedFrom: rewordedBasis,
    ...fitCarried,
  });
}

interface FitAsked {
  budgetLimits?: DirectorLimits;
}

const fitAsked = new Map<string, FitAsked>();

async function seriesBudgetOf(sessionId: string) {
  const ws = await getWorkspace();
  const seriesId = ws.sessions.find((s) => s.id === sessionId)?.seriesId;
  return ws.series.find((s) => s.id === seriesId)?.budget ?? null;
}

export async function fitBudget(
  sessionId: string,
  scriptIds: readonly string[],
  shortened: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  await ensureLoaded();
  const budget = await seriesBudgetOf(sessionId);
  if (!budget) throw new Error("Series chưa có ngân sách");
  const toFit = scriptIds.filter((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    if (!stagedToMake(job) || !videoUntouched(job)) return false;
    fitAsked.set(
      jobKey(job),
      shortened.has(scriptId)
        ? {}
        : { budgetLimits: tighterLimits(job, modelsOf(job), budget.usd) },
    );
    return true;
  });
  await askToStage(sessionId, toFit, true);
  return toFit;
}

export async function noteOverBudgetInSeries(seriesId: string): Promise<void> {
  await ensureLoaded();
  for (const job of [...jobs.values()]) {
    if (job.seriesId === seriesId) await noteOverBudget(jobKey(job), "budget-changed");
  }
}

export async function untouchedStaged(sessionId: string, scriptIds: readonly string[]) {
  await ensureLoaded();
  return scriptIds.filter((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    return stagedToMake(job) && videoUntouched(job);
  });
}

export async function keepOverBudget(sessionId: string, scriptId: string): Promise<boolean> {
  await ensureLoaded();
  let kept = false;
  await update(keyOf(sessionId, scriptId), (job) => {
    if (!mayKeepOverBudget(job)) return job;
    kept = true;
    return { ...job, keptOverBudget: true };
  });
  return kept;
}

const SHOWN_PRICE_ROUNDING_USD = 0.005;

export async function continueAtCeiling(
  sessionId: string,
  scriptId: string,
  shownUsd: number,
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const held = holdAsShown(jobs.get(key), shownUsd);
  await assertRoomFor(1);
  const resumed = await update(key, (job) => {
    if (holdAsShown(job, shownUsd).at !== held.at) throw new Error(PRICE_CHANGED);
    return continuedPastCeiling(heldBeforeGoingOn(job), nowIso());
  });
  if (!resumed) throw new Error(NOT_HELD);
  return null;
}

const NOT_HELD = "Video này không chờ thêm tiền";
const PRICE_CHANGED = "Giá đã đổi, xem giá mới rồi giữ lại";

function holdAsShown(job: VideoJob | undefined, shownUsd: number): AtCeiling {
  const held = job && ceilingWait(job);
  if (!held) throw new Error(NOT_HELD);
  if (held.neededUsd > shownUsd + SHOWN_PRICE_ROUNDING_USD) throw new Error(PRICE_CHANGED);
  return held;
}

export async function stopAtCeiling(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await update(keyOf(sessionId, scriptId), stoppedAtCeiling);
  return null;
}

async function noteOverBudget(key: string, when: "after-staging" | "budget-changed") {
  const job = jobs.get(key);
  const budget = job ? await seriesBudgetOf(job.sessionId) : null;
  if (!job || !budget || !waitsForBudgetChoice(job, budget.usd)) return;
  if (when === "budget-changed" && job.overBudgetNotedUsd === budget.usd) return;
  await update(key, (j) => ({ ...j, overBudgetNotedUsd: budget.usd }));
  const usd = priceWithSpentUsd(job);
  record({
    name: "video-over-budget",
    sessionId: job.sessionId,
    scriptId: job.scriptId,
    seriesId: job.seriesId,
    rev: job.rev ?? 0,
    usd,
    budgetUsd: budget.usd,
  });
}

export async function stagingOf(
  sessionId: string,
  scriptId: string,
): Promise<{ status: StagingStatus; reasons: OutdatedReason[] }> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  const { find, places } = await boardNow(sessionId);
  const script = find(scriptId);
  if (!script) return { status: job && !videoUntouched(job) ? "started" : "none", reasons: [] };
  return {
    status: stagingStatus(job, script, places),
    reasons: outdatedReasons(job, script, places),
  };
}

export async function stopStaging(sessionId: string, scriptId: string): Promise<null> {
  stagings.get(keyOf(sessionId, scriptId))?.abort();
  return null;
}

export async function assertStaged(sessionId: string, scriptIds: string[]): Promise<void> {
  for (const scriptId of scriptIds) {
    if ((await stagingOf(sessionId, scriptId)).status !== "ready") {
      throw new Error("Dàn dựng kịch bản trước khi tạo video");
    }
  }
}

export async function directionUndoable(
  change: Extract<TurnChange, { kind: "direction" }>,
): Promise<boolean> {
  await ensureLoaded();
  const job = jobs.get(keyOf(change.sessionId, change.scriptId));
  const state = fieldState(change, job?.direction ?? null);
  if (state === "as-before") return true;
  return state === "as-left" && Boolean(job) && videoUntouched(job as VideoJob);
}

export async function undoDirection(
  change: Extract<TurnChange, { kind: "direction" }>,
): Promise<boolean> {
  if (!(await directionUndoable(change))) return false;
  const { sessionId, scriptId } = change;
  const key = keyOf(sessionId, scriptId);
  if (fieldState(change, jobs.get(key)?.direction ?? null) === "as-before") return true;
  stagings.get(key)?.abort();
  await update(key, (j) => {
    if (!videoUntouched(j)) return j;
    const { direction: _, ...rest } = j;
    return change.before ? { ...rest, direction: change.before as DirectionEntry[] } : rest;
  });
  await askToStage(sessionId, [scriptId]);
  return true;
}

export async function direct(
  sessionId: string,
  scriptId: string,
  change: { words?: string; want: string; at?: string },
): Promise<null> {
  await ensureLoaded();
  const key = keyOf(sessionId, scriptId);
  const current = jobs.get(key);
  if (current && !videoUntouched(current)) throw new Error("Video đã bắt đầu tạo");
  const noteWish = (before: DirectionEntry[] | undefined, after: DirectionEntry[]) =>
    recordTurnChange({ kind: "direction", sessionId, scriptId, before: before ?? null, after });
  if (!current) {
    const direction = setDirection(undefined, change, nowIso());
    await createJob(sessionId, scriptId, true, "idle", direction, freeToReplace);
    noteWish(undefined, direction);
    return null;
  }
  stagings.get(key)?.abort();
  await update(key, (job) => {
    if (!videoUntouched(job)) return job;
    const direction = setDirection(job.direction, change, nowIso());
    noteWish(job.direction, direction);
    return { ...job, direction };
  });
  return null;
}

async function committedOrThrow(sessionId: string, scriptId: string) {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  assertCommitted(session, (await getBoard(sessionId)).scripts, scriptId);
}

async function removeJob(key: string) {
  const job = jobs.get(key);
  if (!job || !unstarted(job)) return;
  jobs.delete(key);
  record(jobRemoved(job));
  await writes.get(key)?.catch(() => undefined);
  writes.delete(key);
  await rm(job.oldFiles ? join(jobDir(job), JOB_FILE) : jobDir(job), {
    recursive: true,
    force: true,
  });
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("video:job-removed", {
      sessionId: job.sessionId,
      scriptId: job.scriptId,
    });
  }
}

async function syncScripts(sessionId: string, scripts: Script[]) {
  await ensureLoaded();
  const ws = await getWorkspace();
  const seriesId = ws.sessions.find((s) => s.id === sessionId)?.seriesId;
  const fallbackSec = seriesTargetSec(ws.series.find((s) => s.id === seriesId) ?? {});
  for (const job of [...jobs.values()]) {
    if (job.sessionId !== sessionId) continue;
    const script = scripts.find((s) => s.id === job.scriptId);
    await followScriptNow(job, script, ws.assets, fallbackSec);
  }
}

async function followScriptNow(
  job: VideoJob,
  script: Script | undefined,
  all: readonly Asset[],
  seriesFallbackSec: number,
) {
  const key = jobKey(job);
  const { abort, step } = freeSettle(job, script);
  if (abort) stagings.get(key)?.abort();
  try {
    if (step === "remove") await removeJob(key);
    if (step === "keep" && script?.status === "ready") {
      const pace = paceFor(job.lines, scriptTargetSec(script, seriesFallbackSec));
      if (repaced(job, pace) !== job) await update(key, (j) => (j === job ? repaced(j, pace) : j));
    }
    if (step === "product" && script) {
      const followed = followProduct(job, script, productOf(all));
      if (followed.kind !== "patched") {
        console.log(`[video] product change leaves the staging outdated (${followed.why})`);
        return;
      }
      const next = await update(key, (j) => (j === job ? withSpeech(followed.job) : j));
      if (!next?.plan) return;
      await writeJsonAtomic(join(jobDir(next), "plan.json"), next.plan);
      if (next.live) await writeJsonAtomic(join(jobDir(next), "live-plan.json"), next.live);
      await followScriptNow(next, script, all, seriesFallbackSec);
    }
  } catch (error) {
    console.warn("[video] could not follow the script:", (error as Error).message);
  }
}

const productOf = (all: readonly Asset[]) => (id: string) => {
  const a = all.find((x) => x.id === id && x.kind === "product");
  return a ? { id: a.id, name: a.name } : null;
};

async function plannedBasis(job: VideoJob): Promise<RestageBasis | undefined> {
  const { plan, live, productIds } = job;
  if (!plan || !live || plan.source !== "ai" || !productIds) return undefined;
  try {
    const saved = JSON.parse(
      await readFile(join(jobDir(job), "shot-list.json"), "utf8"),
    ) as ShotList;
    const list: ShotList = { ...saved, shots: plan };
    if (!listFitsPlan(list, live.plan)) return undefined;
    return { lines: job.lines, productIds, ...(job.placeId ? { placeId: job.placeId } : {}), list };
  } catch {
    return undefined;
  }
}

async function restageBasis(
  job: VideoJob,
  script: Script,
  places: SeriesPlaces,
): Promise<RestageBasis | undefined> {
  const basis = job.plan ? await plannedBasis(job) : job.restageFrom;
  if (!basis || !basisFits(basis, script, places)) return undefined;
  const edit = classifyScriptEdit(basis.lines, spokenLines(script.lines));
  if (edit.kind === "full") {
    console.log(`[video] script edit stages again in full (${edit.why})`);
    return undefined;
  }
  return basis;
}

export async function followScript(sessionId: string, scriptId: string): Promise<void> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job) return;
  const { ws, series, find } = await boardNow(sessionId);
  await followScriptNow(job, find(scriptId), ws.assets, seriesTargetSec(series ?? {}));
}

export async function videoStarted(sessionId: string, scriptId: string): Promise<boolean> {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  return Boolean(job && !unstarted(job));
}

export async function changesInPlace(
  sessionId: string,
  scriptId: string,
  sent: boolean,
): Promise<boolean> {
  await ensureLoaded();
  return editsInPlace(sent, jobs.get(keyOf(sessionId, scriptId)));
}

export async function runAll(sessionId: string, only?: readonly string[]): Promise<null> {
  await ensureLoaded();
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error("Không tìm thấy phiên này");
  const { board, series, find, places } = await boardNow(sessionId);
  const available = await availabilityIn(session.seriesId);
  const all = await assets();
  const toMake = (scriptId: string, job: VideoJob | undefined, placeNow: SeriesPlaces) => {
    const script = find(scriptId);
    return Boolean(
      job &&
        script &&
        !job.atCeiling &&
        makeableNow(job, script, placeNow, all) &&
        spendingStarts(job, series, nowIso()).kind === "go",
    );
  };
  const committed = committedIds(session, board.scripts).filter(
    (scriptId) => !only || only.includes(scriptId),
  );
  const placeLost = committed.some((scriptId) => {
    const job = jobs.get(keyOf(sessionId, scriptId));
    const script = find(scriptId);
    return Boolean(
      job && script && readyToMake(job, script, places) && placeNeededButGone(job, all),
    );
  });
  const starting = committed.filter((scriptId) =>
    toMake(scriptId, jobs.get(keyOf(sessionId, scriptId)), places),
  );
  if (starting.length) await assertRoomFor(starting.length);
  const refusals = new Set<string>(placeLost ? [PLACE_GONE] : []);
  for (const scriptId of starting) {
    const key = keyOf(sessionId, scriptId);
    const current = jobs.get(key);
    if (!current || !toMake(scriptId, current, places)) continue;
    const voiced = await voiceChoicesOf(current, all);
    const refused = narrationUnreadText(withVoicesChosen(available(current), voiced), all);
    if (refused) {
      refusals.add(refused);
      continue;
    }
    await inCurrentPlace(sessionId, (placeNow) =>
      update(key, (job) => {
        if (!toMake(scriptId, job, placeNow)) return job;
        const decision = spendingStarts(withVoicesChosen(available(job), voiced), series, nowIso());
        return decision.kind === "go" ? runThrough(decision.job, nowIso()) : job;
      }),
    );
  }
  if (refusals.size) throw new Error([...refusals].join(". "));
  return null;
}

const jobOf = async (sessionId: string, scriptId: string) => {
  await ensureLoaded();
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job) throw new Error("Kịch bản này chưa có video");
  return job;
};

async function assertPlaceForFix(job: VideoJob, changes: FixChange[]) {
  if (placeNeededButGone(applyFix(job, changes, nowIso()), await assets())) {
    throw new Error(PLACE_GONE);
  }
}

export async function priceFix(sessionId: string, scriptId: string, changes: FixChange[]) {
  const job = await jobOf(sessionId, scriptId);
  await assertPlaceForFix(job, changes);
  return {
    priceUsd: fixPriceUsd(job, changes, nowIso()),
    ...fixScope(job, changes, nowIso()),
    scenes: fixScenes(job, changes, nowIso()),
    rev: job.rev ?? 0,
  };
}

export async function fix(
  sessionId: string,
  scriptId: string,
  changes: FixChange[],
  rev?: number,
): Promise<null> {
  const job = await jobOf(sessionId, scriptId);
  await committedOrThrow(sessionId, scriptId);
  if (rev !== undefined && rev !== (job.rev ?? 0)) {
    throw new Error("Video đã thay đổi sau đề xuất này");
  }
  const run = (j: VideoJob) =>
    raisedForWorkByHand(applyFix(j, changes, nowIso()), fixPriceUsd(j, changes, nowIso()));
  await assertPlaceForFix(job, changes);
  const reworded = rewordsRefusedLines(job, changes);
  if (reworded) await assertRoomFor(1);
  await scriptFollowsVideo(await update(keyOf(sessionId, scriptId), run), reworded);
  return null;
}

export async function draftWords(
  sessionId: string,
  scriptId: string,
  line: number,
  text: string,
): Promise<VideoJob> {
  const job = await jobOf(sessionId, scriptId);
  if (!lineWordsDraftable(job, line)) throw new Error("Chỉ đổi lời được trên video đã xong");
  const drafted = withWordDraft(job, line, text);
  if (JSON.stringify(drafted.wordDrafts) === JSON.stringify(job.wordDrafts)) return job;
  const next = await update(keyOf(sessionId, scriptId), (j) =>
    lineWordsDraftable(j, line) ? withWordDraft(j, line, text) : j,
  );
  return next ?? job;
}

export async function suggestWords(
  sessionId: string,
  scriptId: string,
  line: number,
): Promise<string | null> {
  const job = await jobOf(sessionId, scriptId);
  if (!lineRefused(job, line)) throw new Error(`Câu ${line + 1} không bị từ chối`);
  const text = await rewordRefusedLine(job, line);
  if (text) await draftWords(sessionId, scriptId, line, text);
  return text;
}

async function scriptFollowsVideo(
  job: VideoJob | null | undefined,
  reworded = false,
): Promise<void> {
  if (!job || job.dubbed || !(job.final || job.previous?.final || reworded)) return;
  try {
    await followVideoWords(job.sessionId, job.scriptId, job.lines);
  } catch (error) {
    console.warn("[video] the script could not take the video's words:", (error as Error).message);
  }
}

async function scriptsFollowTheirVideos(): Promise<void> {
  for (const job of [...jobs.values()]) await scriptFollowsVideo(job);
}

export async function restore(sessionId: string, scriptId: string): Promise<null> {
  const job = await jobOf(sessionId, scriptId);
  const run = (j: VideoJob) => restorePrevious(j, nowIso());
  run(job);
  await scriptFollowsVideo(await update(keyOf(sessionId, scriptId), run));
  await followSubtitlesOf(keyOf(sessionId, scriptId));
  return null;
}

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

async function followSubtitlesOf(key: string): Promise<void> {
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

const OLD_JOB_FILE = "job-cach-cu.json";

export async function remake(sessionId: string, scriptId: string): Promise<null> {
  const old = await jobOf(sessionId, scriptId);
  if (!old.dubbed) throw new Error("Video này không làm theo cách cũ");
  await committedOrThrow(sessionId, scriptId);
  await assertHasPlace(sessionId);
  await writes.get(keyOf(sessionId, scriptId))?.catch(() => undefined);
  await copyFile(join(jobDir(old), JOB_FILE), join(jobDir(old), OLD_JOB_FILE));
  const bumped: VideoJob = { ...old, oldFiles: true, rev: (old.rev ?? 0) + 1 };
  jobs.set(keyOf(sessionId, scriptId), bumped);
  recordDerived(() => jobEvents(old, bumped));
  const direction = anchoredDirection(old.direction, old.lines);
  await createJob(sessionId, scriptId, true, "idle", direction, (current) =>
    Boolean(current?.dubbed),
  );
  await stage(sessionId, [scriptId]);
  return null;
}

export async function jobFor(sessionId: string, scriptId: string): Promise<VideoJob | null> {
  await ensureLoaded();
  return jobs.get(keyOf(sessionId, scriptId)) ?? null;
}

async function stopAtOnce(key: string): Promise<void> {
  await update(key, (job) => stopJob(job, nowIso()));
  void withdrawAll(key, { cancel: falCancelUnlessStarted });
}

export async function stop(sessionId: string, scriptId: string): Promise<null> {
  await ensureLoaded();
  await stopAtOnce(keyOf(sessionId, scriptId));
  return null;
}

export async function stopAll(sessionId: string): Promise<null> {
  await ensureLoaded();
  const making = [...jobs.values()].filter(
    (job) => job.sessionId === sessionId && makingVideo(job),
  );
  await Promise.all(making.map((job) => stopAtOnce(jobKey(job))));
  const waiting = [...jobs.values()].filter((job) => job.sessionId === sessionId && job.atCeiling);
  for (const job of waiting) await update(jobKey(job), stoppedAtCeiling);
  return null;
}

type WithdrawOutcome = (job: VideoJob, request: SentRequest, outcome: CancelOutcome) => unknown;

const currentJob = (key: string) => jobs.get(key) ?? abandoned.get(key);

function cancelSent(job: VideoJob, step: JobStep, cancel: Canceller): Promise<CancelOutcome> {
  const nothingSent = Promise.resolve<CancelOutcome>("removed");
  if ("frame" in step) {
    const frame = job.frames.find((f) => f.id === step.frame);
    return frame ? cancelFrame(job, frame, cancel) : nothingSent;
  }
  if ("shot" in step) {
    const shot = job.shots.find((s) => s.index === step.shot);
    return shot ? cancelShot(job, shot, cancel) : nothingSent;
  }
  if ("segment" in step) {
    const segment = job.segments?.find((s) => s.id === step.segment);
    return segment ? cancelSegment(segment, cancel) : nothingSent;
  }
  if ("swap" in step) {
    const segment = job.segments?.find((s) => s.id === step.swap);
    return segment && swapping(segment) ? cancelSwap(segment, cancel) : nothingSent;
  }
  if ("voice" in step) {
    const voice = voiceOf(job, step.voice);
    return voice ? cancelVoice(voice, cancel) : nothingSent;
  }
  const sound = job.sounds?.find((s) => s.id === step.sound);
  return sound ? soundMaker(job).cancel(job, sound, cancel) : nothingSent;
}

interface Withdrawal {
  cancel: Canceller;
  onOutcome?: WithdrawOutcome;
}

function withdraw(key: string, step: JobStep, { cancel, onOutcome }: Withdrawal): Promise<void> {
  return occupyWhenFree(`${key}|${stepKey(step)}`, async () => {
    const job = currentJob(key);
    const request = job && !makingVideo(job) ? sentRequestOf(job, step) : null;
    if (!job || !request) return;
    const outcome = await cancelSent(job, step, cancel);
    if (outcome === "removed") {
      await update(key, (j) => requestWithdrawn(j, step, request.requestId));
    }
    await onOutcome?.(job, request, outcome);
  });
}

async function withdrawAll(key: string, withdrawal: Withdrawal): Promise<void> {
  const job = currentJob(key);
  const results = await Promise.allSettled(
    (job ? stepsOut(job) : []).map((step) => withdraw(key, step, withdrawal)),
  );
  for (const result of results) {
    if (result.status === "rejected") console.warn("[video] withdraw:", result.reason);
  }
}

async function logAbandoned(job: VideoJob, request: SentRequest, outcome: CancelOutcome) {
  if (!mayStillBeBilled(outcome)) return;
  await logUsage({
    provider: "fal",
    purpose: "video-abandoned",
    requestId: request.requestId,
    cost: request.usd,
    costIsEstimate: true,
    abandoned: true,
    sessionId: job.sessionId,
    scriptId: job.scriptId,
  });
}

const ABANDON_WAIT_MS = 4000;

export async function retryShot(
  sessionId: string,
  scriptId: string,
  shot: number,
  note?: string,
  model?: string,
): Promise<null> {
  await ensureLoaded();
  await committedOrThrow(sessionId, scriptId);
  const current = jobs.get(keyOf(sessionId, scriptId));
  if (current) retryShotState(current, shot, nowIso(), note, model);
  if (!current || !makingVideo(current)) await assertRoomFor(1);
  await update(keyOf(sessionId, scriptId), (job) =>
    raisedForWorkByHand(
      retryShotState(job, shot, nowIso(), note, model),
      retryPriceUsd(job, shot, note, model) ?? 0,
    ),
  );
  return null;
}

const atTempo =
  (tempo: unknown) =>
  ({ tempo: _old, ...job }: VideoJob): VideoJob => {
    const chosen = pickedTempo(tempo) ?? 1;
    return chosen === 1 ? job : { ...job, tempo: chosen };
  };

export async function setTempo(sessionId: string, scriptId: string, tempo: unknown): Promise<null> {
  await ensureLoaded();
  await update(keyOf(sessionId, scriptId), atTempo(tempo));
  return null;
}

export async function setPickedTempo(sessionId: string, tempo: unknown): Promise<null> {
  await ensureLoaded();
  const own = [...jobs.values()].filter((j) => j.sessionId === sessionId);
  const ifStillPicked = (j: VideoJob) => (j.picked ? atTempo(tempo)(j) : j);
  await Promise.all(own.map((job) => update(jobKey(job), ifStillPicked)));
  return null;
}

export async function pickVideos(
  sessionId: string,
  scriptIds: unknown,
  picked: unknown,
): Promise<null> {
  if (!Array.isArray(scriptIds) || typeof picked !== "boolean") {
    throw new Error("Chưa chọn video");
  }
  const run = (j: VideoJob) => withPicked(j, picked);
  const own = await Promise.all(scriptIds.map((id) => jobOf(sessionId, String(id))));
  const keys = own.map(jobKey);
  for (const key of keys) run(jobs.get(key) as VideoJob);
  await Promise.all(keys.map((key) => update(key, run)));
  return null;
}

async function markSaved(saved: VideoJob): Promise<void> {
  await update(jobKey(saved), (j) => withSaved(j, saved, nowIso()));
}

export async function abandonSessions(sessionIds: readonly string[]): Promise<void> {
  await ensureLoaded();
  const keys = [...jobs]
    .filter(([, job]) => sessionIds.includes(job.sessionId))
    .map(([key]) => key);
  for (const key of keys) {
    stagings.get(key)?.abort();
    await update(key, (job) => stopJob(job, nowIso()));
  }
  const withdrawals = keys.map((key) =>
    withdrawAll(key, { cancel: falCancel, onOutcome: logAbandoned }),
  );
  const deadline = Date.now() + ABANDON_WAIT_MS;
  await settledWithin(ABANDON_WAIT_MS, withdrawals);
  for (const key of keys) {
    const job = jobs.get(key);
    if (job) {
      abandoned.set(key, job);
      record(jobRemoved(job));
    }
    jobs.delete(key);
  }
  await settledWithin(
    Math.max(0, deadline - Date.now()),
    keys.map((key) => writes.get(key)),
  );
  for (const key of keys) writes.delete(key);
  noticeMaking();
  void Promise.allSettled(withdrawals).then(() => {
    for (const key of keys) abandoned.delete(key);
  });
}

export async function saveFinal(sessionId: string, scriptId: string): Promise<string | null> {
  const job = jobs.get(keyOf(sessionId, scriptId));
  if (!job?.final) throw new Error("Video chưa xong");
  const delivery = await deliveryOf(job, job.final);
  const safe = (job.title || "video")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .trim()
    .slice(0, 80);
  const options: Electron.SaveDialogOptions = {
    title: "Tải video xuống",
    defaultPath: `${safe || "video"}.mp4`,
    filters: [{ name: "Video", extensions: ["mp4"] }],
  };
  const win = BrowserWindow.getFocusedWindow();
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return null;
  const destination = result.filePath;
  if (isPlainCopy(delivery)) await copyFile(delivery.body, destination);
  else
    await renderedForDelivery(delivery, dirname(destination), (rendered) =>
      rename(rendered, destination),
    );
  await markSaved(job);
  await keepLook(job);
  await keepMaterial(job);
  return result.filePath;
}

const BOOKEND_MISSING = "Không tìm thấy intro/outro của series";

type Delivery = { body: string; tempo: number } & Partial<Record<BookendSlot, string>>;

const isPlainCopy = (delivery: Delivery) =>
  delivery.tempo === 1 && BOOKEND_SLOTS.every((slot) => !delivery[slot]);

async function deliveryOf(job: VideoJob, final: string): Promise<Delivery> {
  const bookends = (await getWorkspace()).series.find((s) => s.id === job.seriesId)?.bookends;
  const delivery: Delivery = { body: join(jobDir(job), final), tempo: jobTempo(job) };
  for (const slot of BOOKEND_SLOTS) {
    const bookend = bookends?.[slot];
    if (!bookend) continue;
    const path = join(bookendsDir(job.seriesId), bookend.file);
    await access(path).catch(() => {
      throw new Error(BOOKEND_MISSING);
    });
    delivery[slot] = path;
  }
  return delivery;
}

async function renderedForDelivery(
  delivery: Delivery,
  folder: string,
  place: (rendered: string) => Promise<void>,
): Promise<void> {
  const rendered = join(folder, `.${randomUUID()}.mp4.tmp`);
  try {
    await renderDelivery({ ...delivery, out: rendered });
    await place(rendered);
  } finally {
    await rm(rendered, { force: true });
  }
}

async function deliverWithoutOverwriting(
  delivery: Delivery,
  folder: string,
  base: string,
  taken: Set<string>,
): Promise<void> {
  if (isPlainCopy(delivery)) {
    await placeWithoutOverwriting(folder, base, taken, (target) =>
      copyFile(delivery.body, target, constants.COPYFILE_EXCL),
    );
    return;
  }
  await renderedForDelivery(delivery, folder, (rendered) =>
    placeWithoutOverwriting(folder, base, taken, (target) => link(rendered, target)),
  );
}

async function placeWithoutOverwriting(
  folder: string,
  base: string,
  taken: Set<string>,
  place: (target: string) => Promise<void>,
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const name = freeFileName(base, taken);
    taken.add(sameFileName(name));
    try {
      await place(join(folder, name));
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error(`No free file name for ${base}`);
}

const keepMaterial = (job: VideoJob) =>
  markVideoKept(job).catch((error) => console.error("[material] could not mark kept", error));

async function keepLook(job: VideoJob): Promise<void> {
  if (job.packedAt) return;
  try {
    const inputs = await frameInputs(job);
    await saveLook(job, jobDir(job), await assets(), inputs?.place);
    await noStopOnceLookKept(job.seriesId);
  } catch (error) {
    console.error("[video] could not save the series look", error);
  }
}

const stopsUnstarted = (job: VideoJob) => Boolean(job.pause) && unstarted(job);

async function noStopOnceLookKept(seriesId: string): Promise<void> {
  if (!(await readLook(seriesId))) return;
  for (const job of [...jobs.values()]) {
    if (job.seriesId !== seriesId || !stopsUnstarted(job)) continue;
    await update(jobKey(job), (j) => {
      if (!stopsUnstarted(j)) return j;
      const { pause: _, ...rest } = j;
      return rest;
    }).catch((error) => console.error("[video] could not remove the stop", error));
  }
}

async function batchNames(sessionId: string): Promise<BatchNames> {
  const ws = await getWorkspace();
  const session = ws.sessions.find((s) => s.id === sessionId);
  const series = ws.series.find((s) => s.id === session?.seriesId);
  return { series: series?.name, session: session?.name ?? "" };
}

export async function saveFinals(
  sessionId: string,
): Promise<{ folder: string; failed: string[] } | null> {
  await ensureLoaded();
  const board = await getBoard(sessionId);
  const own = new Map(
    [...jobs.values()].filter((j) => j.sessionId === sessionId).map((j) => [j.scriptId, j]),
  );
  const videos = exportableVideos(board.scripts, own);
  const { files } = exportPlan(videos, pickedVideos(videos));
  if (!files.length) throw new Error("Chưa chọn video");
  const parent = await saveFolderForBatch();
  if (!parent) return null;
  const folder = join(parent, batchFolderName(await batchNames(sessionId), new Date()));
  await mkdir(folder, { recursive: true });
  const taken = new Set((await readdir(folder)).map(sameFileName));
  const failed: string[] = [];
  const lookFrom = new Set<string>();
  for (const file of files) {
    const job = own.get(file.scriptId) as VideoJob;
    try {
      await deliverWithoutOverwriting(await deliveryOf(job, file.final), folder, file.base, taken);
      await markSaved(job);
      if (file.inUse) lookFrom.add(file.scriptId);
    } catch (error) {
      console.error(`[video] could not save video #${file.number}`, error);
      failed.push(file.scriptId);
    }
  }
  for (const scriptId of lookFrom) await keepLook(own.get(scriptId) as VideoJob);
  for (const scriptId of lookFrom) await keepMaterial(own.get(scriptId) as VideoJob);
  return { folder, failed };
}

const POLL_MS = { live: 5000, fixture: 1000 };

const isPoll = (action: JobAction) =>
  action.kind === "poll-shot" ||
  action.kind === "poll-frame" ||
  action.kind === "poll-sound" ||
  action.kind === "poll-segment" ||
  action.kind === "poll-swap" ||
  action.kind === "poll-voice";

const isAssembly = (action: JobAction) => action.kind === "assemble" || action.kind === "recut";

const assemblyRunning = () =>
  [...busy].some((b) => b.endsWith("|assemble") || b.endsWith("|recut"));

function requestsAtOnce(): number {
  const requests = Number(process.env.HYAN_REQUESTS_AT_ONCE);
  return Number.isInteger(requests) && requests > 0 ? requests : PROVIDER_REQUESTS_AT_ONCE;
}

const sendsUnderway = new Set<string>();

const underwayPrices = new Map<string, SendUnderway>();

async function underway<T>(
  busyKey: string,
  send: SendUnderway,
  work: () => Promise<T>,
): Promise<T> {
  sendsUnderway.add(busyKey);
  underwayPrices.set(busyKey, send);
  try {
    return await work();
  } finally {
    sendsUnderway.delete(busyKey);
    underwayPrices.delete(busyKey);
  }
}

function underwayOf(key: string): SendUnderway[] {
  return [...underwayPrices]
    .filter(([busyKey]) => busyKey.startsWith(`${key}|`))
    .map(([, send]) => send);
}

function underwayBesides(key: string, step: JobStep): SendUnderway[] {
  const mine = stepKey(step);
  return underwayOf(key).filter(({ action }) => {
    const other = stepOfSend(action);
    return !other || stepKey(other) !== mine;
  });
}

function placesTaken(all: readonly VideoJob[]): Set<string> {
  const inFlight = all.flatMap((job) =>
    requestsInFlight(job).map((item) => `${jobKey(job)}|${item}`),
  );
  return new Set([...inFlight, ...sendsUnderway]);
}

function pump() {
  if (!loaded || !accepting) return;
  const all = [...jobs.values()];

  const now = Date.now();
  const planned = all
    .filter((job) => !waitingForNetwork(job, now))
    .flatMap((job) => {
      const key = jobKey(job);
      return actionsUnderCeiling(job, key).map((action) => ({
        job,
        key,
        action,
        busyKey: `${key}|${actionKey(action)}`,
      }));
    });
  const pollEvery =
    providerMode() === "live"
      ? pollEveryMs(POLL_MS.live, planned.filter(({ action }) => isPoll(action)).length)
      : POLL_MS.fixture;
  const due = planned.filter(
    ({ action, busyKey }) =>
      (actionsHeldUntil.get(busyKey) ?? 0) <= now &&
      (!isPoll(action) || now - (lastPoll.get(busyKey) ?? 0) >= pollEvery),
  );
  const limit = requestsAtOnce();
  const pass = withinBudget(due, placesTaken(all), limit);
  for (const { job, key, action, busyKey } of pass.granted) {
    if (isAssembly(action) && assemblyRunning()) continue;
    if (isPoll(action)) lastPoll.set(busyKey, now);
    const work = () => perform(key, action);
    const send = () => underway(busyKey, { action, priceUsd: sendPriceUsd(job, action) }, work);
    void occupy(busyKey, sendsRequest(job, action) ? send : work).catch((error) =>
      console.error("[video]", action.kind, error),
    );
  }

  const next = videoToStart(all, pass, limit);
  if (next) {
    void update(jobKey(next), (job) =>
      job.status === "waiting" ? { ...job, status: "running", phaseStartedAt: nowIso() } : job,
    );
  }
}

const passUnderCeiling = (job: VideoJob, key: string) =>
  withinCeiling(job, nextActions(job, busyFor(key)), underwayOf(key));

function actionsUnderCeiling(job: VideoJob, key: string): JobAction[] {
  const pass = passUnderCeiling(job, key);
  if (stuckAtCeiling(job, pass, busyFor(key))) {
    void update(key, (j) => {
      const current = passUnderCeiling(j, key);
      return stuckAtCeiling(j, current, busyFor(key))
        ? heldAtCeiling(j, current.held, nowIso())
        : j;
    }).then((saved) =>
      console.log(
        `[video] ${key}: at its ceiling $${saved?.ceilingUsd?.toFixed(2)}, needs $${saved?.atCeiling?.neededUsd.toFixed(2)} more`,
      ),
    );
  }
  return pass.allowed;
}

function occupy<T>(busyKey: string, work: () => Promise<T>): Promise<T> {
  busy.add(busyKey);
  const running = work().finally(() => {
    busy.delete(busyKey);
    if (inProgress.get(busyKey) === settled) inProgress.delete(busyKey);
    schedule();
  });
  const settled = running.then(
    () => undefined,
    () => undefined,
  );
  inProgress.set(busyKey, settled);
  return running;
}

async function occupyWhenFree<T>(busyKey: string, work: () => Promise<T>): Promise<T> {
  for (let current = inProgress.get(busyKey); current; current = inProgress.get(busyKey)) {
    await current;
  }
  return occupy(busyKey, work);
}

function busyFor(key: string): Set<string> {
  const prefix = `${key}|`;
  return new Set([...busy].filter((b) => b.startsWith(prefix)).map((b) => b.slice(prefix.length)));
}

async function perform(key: string, action: JobAction): Promise<void> {
  const job = jobs.get(key);
  if (!job) return;
  switch (action.kind) {
    case "plan":
      return runPlan(key, job, new AbortController().signal);
    case "timeline":
      return runSpeechTimeline(key, job);
    case "frame":
      return runFrame(key, job, action.frame);
    case "poll-frame":
      return runPollFrame(key, job, action.frame);
    case "submit-shot":
      return runSubmitShot(key, job, action.index);
    case "poll-shot":
      return runPollShot(key, job, action.index);
    case "submit-sound":
      return runSubmitSound(key, job, action.sound);
    case "poll-sound":
      return runPollSound(key, job, action.sound);
    case "submit-segment":
      return runSubmitSegment(key, job, action.segment);
    case "poll-segment":
      return runPollSegment(key, job, action.segment);
    case "submit-swap":
      return runSubmitSwap(key, job, action.segment);
    case "poll-swap":
      return runPollSwap(key, job, action.segment);
    case "voices":
      return runVoices(key, job);
    case "submit-voice":
      return runSubmitVoice(key, job, action.voice);
    case "poll-voice":
      return runPollVoice(key, job, action.voice);
    case "assemble":
      return runAssemble(key, job);
    case "recut":
      return runRecut(key, job);
  }
}

const fail = (key: string, error: unknown) =>
  update(key, (job) => ({ ...job, status: "failed", error: (error as Error).message }));

async function offline(key: string, error: unknown): Promise<boolean> {
  if (!isNetworkError(error)) return false;
  const message = error instanceof Error ? error.message : String(error);
  const cause = (error as { cause?: { code?: string } })?.cause?.code;
  console.warn(`[video] offline, will retry: ${message}${cause ? ` (${cause})` : ""}`);
  await update(key, (j) => wentOffline(j, message, Date.now()));
  return true;
}

async function online(key: string) {
  providerReachedAtMs = Date.now();
  if (jobs.get(key)?.offline) await update(key, backOnline);
}

async function assets(): Promise<Asset[]> {
  return (await getWorkspace()).assets;
}

const seriesStaged = (job: VideoJob) => () =>
  [...jobs.values()].filter(
    (j) => j.seriesId === job.seriesId && j.plan && jobKey(j) !== jobKey(job),
  );

async function placedForStaging(key: string, job: VideoJob): Promise<VideoJob> {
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

function withPlacePicture(job: VideoJob, all: readonly Asset[]): VideoJob {
  const place = job.useEnvironment ? all.find((a) => a.id === job.placeId) : undefined;
  if (place && !place.images.length) return job.placePicture ? job : { ...job, placePicture: {} };
  if (!job.placePicture) return job;
  const { placePicture: _, ...rest } = job;
  return rest;
}

async function runPlan(key: string, given: VideoJob, signal: AbortSignal) {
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

async function settleStaged(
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
    return staging.status === "idle" ? staging : withFirstPass(staging, nowIso());
  });
}

async function runSpeechTimeline(key: string, job: VideoJob) {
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

async function frameInputs(job: VideoJob): Promise<FrameInputs | null> {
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

async function seriesModelsOf(key: string) {
  const job = jobs.get(key);
  if (!job || job.modelsKept) return undefined;
  const series = (await getWorkspace()).series.find((s) => s.id === job.seriesId);
  return series ? seriesPickedModels(series) : undefined;
}

async function keptModels(key: string): Promise<VideoJob | null> {
  const picked = await seriesModelsOf(key);
  return update(key, (j) => keepModels(j, picked));
}

const UNCERTAIN_RECHECK_MS = 20_000;

function holdStep(key: string, step: JobStep) {
  actionsHeldUntil.set(`${key}|${stepKey(step)}`, Date.now() + UNCERTAIN_RECHECK_MS);
}

async function stillUncertain(key: string, step: JobStep, mark: string): Promise<boolean> {
  let verdict: Awaited<ReturnType<typeof attemptVerdict>>;
  try {
    verdict = await attemptVerdict(mark);
  } catch (error) {
    if (!(await offline(key, error))) holdStep(key, step);
    return true;
  }
  await online(key);
  if (verdict.state === "accepted") {
    console.log(`[video] ${stepKey(step)}: found its request ${verdict.record.requestId} at fal`);
    await update(key, (j) => attachRecord(j, step, verdict.record));
    return true;
  }
  if (verdict.state === "wait") {
    holdStep(key, step);
    return true;
  }
  return false;
}

async function heldByAnEarlierSend(key: string, step: JobStep): Promise<boolean> {
  const current = jobs.get(key);
  const mark = current && sendingOf(current, step);
  if (!mark) return false;
  if (await stillUncertain(key, step, mark)) return true;
  await update(key, (j) => (sendingOf(j, step) === mark ? withoutSending(j, step) : j));
  return true;
}

async function markSending(key: string, step: JobStep): Promise<VideoJob | null> {
  if (await heldByAnEarlierSend(key, step)) return null;
  const picked = await seriesModelsOf(key);
  let refused = false;
  const marked = await update(key, (j) => {
    if (j.status !== "running") {
      refused = true;
      return j;
    }
    const kept = keepModels(j, picked);
    if (!mayStartSend(kept, step, underwayBesides(key, step))) {
      refused = true;
      return refusedAtCeiling(j, step);
    }
    return withSending(kept, step, randomUUID(), stepPriceUsd(kept, step));
  });
  return refused ? null : marked;
}

async function uncertainSubmission(key: string, step: JobStep, error: unknown): Promise<boolean> {
  if (!(error instanceof UncertainSubmission)) return false;
  console.warn(`[video] ${stepKey(step)}: not known whether fal got it (${error.message})`);
  if (!(await offline(key, error.cause))) holdStep(key, step);
  return true;
}

async function keepSentId(step: JobStep, store: () => Promise<unknown>): Promise<boolean> {
  try {
    await store();
    return true;
  } catch (error) {
    console.warn(`[video] ${stepKey(step)}: sent, but its request id was not saved:`, error);
    return false;
  }
}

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

const frameFile = (job: VideoJob, frame: JobFrame) =>
  revFile(job, `still-${frame.id.replace(/[^a-z0-9-]+/gi, "-")}`, "png");

async function runFrame(key: string, job: VideoJob, frameId: string) {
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
    if (providerBusy(error)) {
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

const planned = plannedFrame;

const PLACE_PICTURE_FAILED = "Không tạo được ảnh bối cảnh";

async function placeDrawnFor(key: string, job: VideoJob): Promise<VideoJob> {
  if (!job.placeId) return job;
  let made: PictureMade | null;
  try {
    made = await pictureForPlace(job.placeId);
  } catch (error) {
    if (error instanceof UncertainSubmission || isNetworkError(error) || providerBusy(error)) {
      throw error;
    }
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

const MATERIAL_RECHECK_MS = 2000;
const actionsHeldUntil = new Map<string, number>();

function heldForAnotherVideo(busyKey: string, waits: boolean, what: string): boolean {
  if (!waits) {
    actionsHeldUntil.delete(busyKey);
    return false;
  }
  if (!actionsHeldUntil.has(busyKey)) console.log(`[video] ${what} waits for another video`);
  actionsHeldUntil.set(busyKey, Date.now() + MATERIAL_RECHECK_MS);
  return true;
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

async function clipFromAnotherVideo(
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

const shotClipFile = (job: VideoJob, index: number) =>
  revFile(job, `shot-${String(index + 1).padStart(2, "0")}`, "mp4");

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

async function replayedFromMaterial(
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

async function afterTheDeadline(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked },
  answer: PollAnswer,
  cancel: () => Promise<CancelOutcome>,
): Promise<"watching" | Exclude<CancelOutcome, "completed"> | null> {
  const asked = cancelAskedFor(item);
  const late = pastDeadline(kind, item.submittedAt, asked?.at, Date.now(), answer);
  if (!late || !item.requestId) return null;
  if (late === "give-up") return asked?.unconfirmed ? "unknown" : "may-complete";
  if (late === "wait" && !asked?.unconfirmed) return "watching";
  const outcome = await cancel();
  if (outcome === "removed") return "removed";
  if (outcome === "completed") return "watching";
  const cancelAsked: CancelAsked = {
    requestId: item.requestId,
    at: asked?.at ?? nowIso(),
    ...(outcome === "unknown" ? { unconfirmed: true as const } : {}),
  };
  if (!asked) console.warn(`[video] ${stepKey(step)}: cancel not confirmed (${outcome}), watching`);
  await update(key, (j) => withCancelAsked(j, step, cancelAsked));
  return "watching";
}

async function runPollFrame(key: string, job: VideoJob, frameId: string) {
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
      ? await checkStill(frame, path, job.plan, job.sessionId, await productsShownIn(job, frame))
      : NO_PROBLEM;
    problem = check.problem;
    const verdict = stillVerdict(check, frame, Boolean(job.speechReadOnly));
    if (verdict === "refuse") {
      await update(key, (j) => ({
        ...j,
        frames: j.frames.map((f) => (f.id === frameId ? stillRefused(f, FACE_STILL_SHOWN) : f)),
      }));
      return;
    }
    if (verdict === "draw-again" && jobs.get(key)?.status === "running") {
      const rejected = check.problem ?? "";
      await update(key, (j) => ({
        ...j,
        frames: j.frames.map((f) =>
          f.id === frameId ? stillToDrawAgain(f, rejected, frameModelId(j, f)) : f,
        ),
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
      frames: j.frames.map((f) =>
        f.id === frameId
          ? {
              ...f,
              file,
              source: "generated" as const,
              reuseSavedUsd: undefined,
              ...(problem ? { check: problem } : {}),
            }
          : f,
      ),
    };
    return jobPhase(done) === "shots" ? { ...done, phaseStartedAt: nowIso() } : done;
  });
}

const overdue = (
  kind: RequestKind,
  item: { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked },
) => pastDeadline(kind, item.submittedAt, cancelAskedFor(item)?.at, Date.now(), "pending") !== null;

type PolledItem = { requestId?: string; submittedAt?: string; cancelAsked?: CancelAsked };

async function pollAnswer(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: PolledItem,
  poll: () => Promise<StepPoll>,
): Promise<StepPoll | null> {
  let result: StepPoll;
  try {
    result = await poll();
  } catch (error) {
    if (await pollFailedInTime(key, step, kind, item, error)) return null;
    return { state: "pending" };
  }
  pollTroubles.delete(`${key}|${stepKey(step)}`);
  await online(key);
  return result;
}

async function pollFailedInTime(
  key: string,
  step: JobStep,
  kind: RequestKind,
  item: PolledItem,
  error: unknown,
): Promise<boolean> {
  if (!item.requestId) return true;
  if (answeredByTheServer(error)) providerReachedAtMs = Date.now();
  const verdict = pollTroubleVerdict(error, {
    overdue: overdue(kind, item),
    providerReachedAtMs,
    nowMs: Date.now(),
  });
  switch (verdict) {
    case "wait-offline":
      if (!("sound" in step)) await offline(key, error);
      return true;
    case "poll-later":
      pollLater(key, step, error);
      return true;
    case "local-failure":
      if ("sound" in step) await soundPollThrew(key, step.sound, item.requestId, error);
      else await localPollFailed(key, step, item.requestId, error);
      return true;
    case "deadline":
      if (isNetworkError(error)) pollLater(key, step, error);
      console.warn(`[video] ${stepKey(step)}: poll failed past its deadline:`, error);
      return false;
  }
}

function pollLater(key: string, step: JobStep, error: unknown) {
  const busyKey = `${key}|${stepKey(step)}`;
  const tries = (pollTroubles.get(busyKey) ?? 0) + 1;
  pollTroubles.set(busyKey, tries);
  actionsHeldUntil.set(busyKey, Date.now() + retryDelayMs(tries));
  const message = error instanceof Error ? error.message : String(error);
  console.warn(
    `[video] ${stepKey(step)}: poll failed ${tries} in a row, polls again later: ${message}`,
  );
}

async function sentAgainAfterBusyAnswer(
  key: string,
  step: JobStep,
  requestId: string | undefined,
  failed: { message: string; busy?: true },
): Promise<boolean> {
  const current = jobs.get(key);
  if (!failed.busy || !current || !requestId) return false;
  if (!sentAgainAfterBusy(current, step, requestId, failed.message, Date.now())) return false;
  console.warn(
    `[video] ${stepKey(step)}: the service failed the request, sends again: ${failed.message}`,
  );
  await update(key, (j) => sentAgainAfterBusy(j, step, requestId, failed.message, Date.now()) ?? j);
  return true;
}

async function localPollFailed(key: string, step: JobStep, requestId: string, error: unknown) {
  console.warn("[video] poll:", error);
  const message = (error as Error).message || String(error);
  await update(key, (j) => localWorkFailed(j, step, requestId, message));
}

async function keptResultFailed(key: string, step: JobStep, requestId: string, error: unknown) {
  if (await offline(key, error)) return;
  await keptResultFailedOffNetwork(key, step, requestId, error);
}

async function keptResultFailedOffNetwork(
  key: string,
  step: JobStep,
  requestId: string,
  error: unknown,
) {
  if (resultLinkGone((error as { status?: unknown }).status)) {
    await update(key, (j) => stepGaveUp(j, step, resultFailure(error)));
    return;
  }
  console.warn("[video] work on a paid result:", error);
  await update(key, (j) => localWorkFailed(j, step, requestId, resultFailure(error)));
}

function resultFailure(error: unknown): string {
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number") return downloadFailedMessage(status);
  return unreadableResultMessage((error as Error).message || String(error));
}

function stillQueuedToSend(key: string, index: number) {
  const latest = jobs.get(key);
  return latest?.status === "running" && latest.shots[index]?.state === "queued";
}

async function runSubmitShot(key: string, job: VideoJob, index: number) {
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

async function runPollShot(key: string, job: VideoJob, index: number) {
  const shot = job.shots[index];
  if (!shot?.requestId) return;
  const dir = jobDir(job);
  let url = shot.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { shot: index }, "clip", shot, () =>
      pollMotion(job, shot),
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
            shotEstimateUsd(j, shot),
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
  if (!redoFits(rejectClip(current, shot.index, url), step, underwayOf(key))) return false;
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
    setAsideNow = redone !== j && redoFits(redone, step, underwayOf(key));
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

async function writtenWhole(file: string, write: (partial: string) => Promise<unknown>) {
  const partial = join(dirname(file), `.${randomUUID()}-${basename(file)}`);
  try {
    await write(partial);
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

const voiceSampleCut = (job: VideoJob, file: string, seconds: number) =>
  join(jobDir(job), `voice-${basename(file, extname(file))}-${seconds}s.mp3`);

async function voiceSampleFor(
  job: VideoJob,
  model: VideoModel,
  sample: string,
): Promise<string | null> {
  const { min, max } = speechSide(model).voiceSec;
  const seconds = await probeSeconds(sample);
  if (seconds + 1e-3 < min) return null;
  if (seconds <= max) return sample;
  const cut = voiceSampleCut(job, sample, max);
  if (!(await fileExists(cut)))
    await writtenWhole(cut, (partial) => audioPart(sample, max, partial));
  return cut;
}

const patchSegmentOf = (key: string, id: string) => (patch: Partial<JobSegment>) =>
  update(key, (j) => ({
    ...j,
    segments: j.segments?.map((s) => (s.id === id ? { ...s, ...patch } : s)),
  }));

async function runSubmitSegment(key: string, initial: VideoJob, id: string) {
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

async function runPollSegment(key: string, job: VideoJob, id: string) {
  const segment = job.segments?.find((s) => s.id === id);
  if (!segment?.requestId) return;
  const dir = jobDir(job);
  let url = segment.resultUrl;
  if (!url) {
    const result = await pollAnswer(key, { segment: id }, "clip", segment, () =>
      pollSegment(job, segment),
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
            segmentEstimateUsd(j, segment),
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
  const added = redoFits(rejectSegmentClip(current, id, url), step, underwayOf(key))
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
        setAsideNow = redone !== j && redoFits(redone, step, underwayOf(key));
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

async function runSubmitSwap(key: string, job: VideoJob, id: string) {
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

async function runPollSwap(key: string, job: VideoJob, id: string) {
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

const UNKNOWN_CHARACTER_VOICE = defaultVoiceText(characterVoiceTraits("", ""));

async function characterVoiceChoice(character: Asset, all: readonly Asset[]): Promise<VoiceChoice> {
  const text = characterVoice(character, all);
  const traits = guessVoiceTraits(character.name, character.description);
  const pinned = pinnedVoiceChoice(character, text, traits);
  if (pinned && (await sampleExists(pinned.file))) return pinned;
  return voiceChoice(character.id, text, traits);
}

async function voiceChoicesOf(job: VideoJob, all: readonly Asset[]): Promise<VoiceChoice[]> {
  return Promise.all(
    voicesNeeded(job).map((id) => {
      const character = all.find((a) => a.id === id && a.kind === "character");
      return character
        ? characterVoiceChoice(character, all)
        : voiceChoice(id, UNKNOWN_CHARACTER_VOICE, {});
    }),
  );
}

async function followVoicesOf(key: string, all: readonly Asset[]): Promise<void> {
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

async function runVoices(key: string, job: VideoJob) {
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

async function runSubmitVoice(key: string, job: VideoJob, id: string) {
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

async function runPollVoice(key: string, job: VideoJob, id: string) {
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

async function runSubmitSound(key: string, job: VideoJob, id: string) {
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
    else await soundFailed(key, id, (error as Error).message || String(error));
  }
}

async function runPollSound(key: string, job: VideoJob, id: string) {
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

async function soundPollThrew(key: string, id: string, requestId: string, error: unknown) {
  console.warn("[video] sound poll:", error);
  await update(key, (j) =>
    localWorkFailed(j, { sound: id }, requestId, (error as Error).message || String(error)),
  );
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

async function runAssemble(key: string, job: VideoJob) {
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

async function runRecut(key: string, job: VideoJob) {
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
