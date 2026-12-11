import { ceilingOnRelaunch } from "../../../shared/cost/budget-start";
import {
  heldAtCeiling,
  sendPriceUsd,
  stuckAtCeiling,
  withHeldRedosDropped,
  withinCeiling,
} from "../../../shared/cost/ceiling";
import {
  actionKey,
  type JobAction,
  nextActions,
  resumesOnStart,
  type VideoJob,
  waitingForNetwork,
} from "../../../shared/video-job";
import {
  PROVIDER_REQUESTS_AT_ONCE,
  pollEveryMs,
  sendsRequest,
  videoToStart,
  withinBudget,
} from "../../../shared/video-queue";
import { onBoardChanged } from "../../board";
import { onMaterialChanged } from "../../material";
import { providerMode } from "../../providers";
import { getWorkspace } from "../../store";
import { watchSleep } from "../../unattended";
import { runAssemble, runRecut } from "./assembly";
import { noStopOnceLookKept } from "./delivery";
import { ensureLoaded, loaded } from "./loading";
import { noticeMaking } from "./notices";
import { runFrame, runPollFrame } from "./pictures";
import { scriptsFollowTheirVideos, syncScripts } from "./script-follow";
import { runPollShot, runSubmitShot } from "./shots";
import { busyFor, occupy, placesTaken, underway, underwayOf } from "./slots";
import { runPollSound, runSubmitSound } from "./sound-steps";
import { runPollSegment, runPollSwap, runSubmitSegment, runSubmitSwap } from "./speech-steps";
import { runPlan, runSpeechTimeline } from "./staging-run";
import { followMaterial } from "./starting";
import {
  actionsHeldUntil,
  busy,
  clipRatesNow,
  inProgress,
  jobKey,
  jobs,
  lastPoll,
  nowIso,
  settledWithin,
  writes,
} from "./state";
import { schedule, setPump, update, wokeUp } from "./store";
import { followVoices, runPollVoice, runSubmitVoice, runVoices } from "./voices";

const TICK_MS = 1000;

let accepting = true;

let timer: NodeJS.Timeout | null = null;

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
      await update(jobKey(job), (current) => ceilingOnRelaunch(current, budgetUsd, clipRatesNow()));
    }
  }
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
    const send = () =>
      underway(busyKey, { action, priceUsd: sendPriceUsd(job, action, clipRatesNow()) }, work);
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
  withinCeiling(job, nextActions(job, busyFor(key)), clipRatesNow(), underwayOf(key));

function actionsUnderCeiling(job: VideoJob, key: string): JobAction[] {
  const pass = passUnderCeiling(job, key);
  if (withHeldRedosDropped(job, pass.held, nowIso()) !== job) {
    void update(key, (j) => withHeldRedosDropped(j, passUnderCeiling(j, key).held, nowIso()));
    return pass.allowed;
  }
  if (stuckAtCeiling(job, pass, busyFor(key))) {
    void update(key, (j) => {
      const current = passUnderCeiling(j, key);
      return stuckAtCeiling(j, current, busyFor(key))
        ? heldAtCeiling(j, current.held, nowIso(), clipRatesNow())
        : j;
    }).then((saved) =>
      console.log(
        `[video] ${key}: at its ceiling $${saved?.ceilingUsd?.toFixed(2)}, needs $${saved?.atCeiling?.neededUsd.toFixed(2)} more`,
      ),
    );
  }
  return pass.allowed;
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

setPump(pump);
