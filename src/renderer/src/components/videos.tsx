import { formatClock, formatSeconds, scriptNumber } from "@shared/board";
import { kindsMade } from "@shared/cost/before-staging";
import { priceWithSpentUsd, waitsForBudgetChoice } from "@shared/cost/budget-batch";
import { spentUsd } from "@shared/cost/charges";
import { costToFinishUsd, inFlightUsd, stillToPayUsd } from "@shared/cost/estimate";
import { swapsTheVoice } from "@shared/cost/swap-cost";
import { estimateText, moneyText, paidSoFar } from "@shared/cost/table";
import { formatCost } from "@shared/credits";
import { failedUnpaid, MODELS_KEPT, modelsOpen, videoUntouched } from "@shared/edit-in-place";
import { mediaUrl, type Script, type Session } from "@shared/ipc";
import { cleanWords, draftOf, scenesText } from "@shared/line-words";
import { orderOpen, unsettledIds, usedUsd, type VideoOrder } from "@shared/make-order";
import { inGroups, RECOMMENDED_LABEL } from "@shared/model-groups";
import { shotModelId } from "@shared/model-requests";
import {
  MODEL_KIND_ORDER,
  MODEL_KINDS,
  type ModelKind,
  modelName,
  modelsLabel,
  resolvedModels,
  type SeriesModels,
  unitPriceLabel,
} from "@shared/models";
import { isNetworkMessage } from "@shared/net-error";
import { scriptSeconds } from "@shared/pace";
import { makingVideo, stillOwedHint } from "@shared/paid-work";
import { phaseSecNow, timed, totalSec } from "@shared/phase-clock";
import { committedIds, finishedScripts } from "@shared/ready-check";
import { subtitlesBeingMade, subtitlesWanted } from "@shared/recut";
import {
  asksForWishAndModel,
  failedVoiceAt,
  type RedoTarget,
  readSegmentOf,
  redoChange,
  redoKind,
  redoTargets,
} from "@shared/redo-targets";
import { lineBlocked, refusedLines, refusedLineText } from "@shared/refused-words";
import { sceneNotes } from "@shared/scene-notes";
import { seriesTargetSec as targetSecOf } from "@shared/series-guide";
import { READ_LABEL } from "@shared/speech-reading";
import { OUTDATED_TEXT, readyToMake } from "@shared/staging-status";
import { finishedLength, jobTempo } from "@shared/tempo";
import { usedModels } from "@shared/used-models";
import {
  applyFix,
  canFix,
  canRestore,
  type FixChange,
  fixPriceUsd,
  fixScenes,
  MADE_THE_OLD_WAY,
  previousIsNewer,
  retryPriceUsd,
  wordChanges,
  wordsChangeable,
} from "@shared/video-fix";
import {
  doneShots,
  failedSegmentAt,
  followSeriesModels,
  frameFor,
  frameModelId,
  isGenerated,
  type JobShot,
  jobPhase,
  madeByProvider,
  modelsOf,
  onlyRefusedLinesLeft,
  remainingSec,
  type StepAverages,
  segmentAnchor,
  speechChoice,
  stopsForPreview,
  type TimedPhase,
  type VideoJob,
  waitLine,
} from "@shared/video-job";
import type { VideoModelId } from "@shared/video-models";
import { SWAP_LABEL } from "@shared/voice-swap";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  Check,
  Clock,
  Copy,
  Ellipsis,
  History,
  LoaderCircle,
  Maximize2,
  MessageSquarePlus,
  Pause,
  Pencil,
  Play,
  RotateCw,
  TriangleAlert,
  WandSparkles,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { editAsNewVersion, mentionInChat, reloadBoard, useBoard, useBoardError } from "@/lib/board";
import { requestScene, sceneRequestTaken, useSceneRequest } from "@/lib/scene-request";
import { type ScriptStaging, STAGE_LABEL, stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import {
  markHeard,
  reloadVideoJobs,
  useHeard,
  useNow,
  useVideoJobs,
  useVideoJobsError,
} from "@/lib/video-jobs";
import { PLAYER_FRAME, playAtTempo } from "@/lib/video-playback";
import {
  refreshWorkspace,
  useSeriesTargetSec,
  useSessionBookends,
  useWorkspace,
} from "@/lib/workspace";
import { agentWork } from "@/lib/wow-mode";
import { BoardToast } from "./board-notice";
import { AtCeilingActions, OverBudgetChoices, scriptsOf, VideosBudget } from "./budget-bar";
import { useSeriesPrices } from "./budget-chip";
import { type Fact, Facts } from "./facts";
import { ImageViewer, type ViewerImage } from "./image-viewer";
import { LivePlanFold } from "./live-plan";
import { LoadError } from "./load-error";
import { MakeAll, priceOfThisHold, useBatch } from "./make-all";
import {
  MODELS_LABEL,
  ModelChoiceRows,
  ModelsChip,
  ModelsMenu,
  SUBMENU_POPUP,
} from "./models-chip";
import { Page } from "./page";
import { stagingText, useMakeVideos } from "./ready-check";
import { PlanningSteps } from "./shot-brief";
import { InlineMenuTrigger, TempoMenu } from "./tempo-menu";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Input } from "./ui/input";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "./ui/menu";
import { SettingChip } from "./ui/setting-chip";
import { Switch } from "./ui/switch";
import { Tabs, TabsList, TabsTab } from "./ui/tabs";
import { Textarea } from "./ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import { BookendsNote, VideoLength } from "./video-length";
import { seriesModelsView } from "./video-model-menu";
import { OpenedHeader, VideoParts } from "./video-parts";
import { type ListPlace, placeIn } from "./video-table";

const STOP_HOLD_MS = 1200;
export function VideosList({ sessionId }: { sessionId: string }) {
  const board = useBoard(sessionId);
  const { sessions } = useWorkspace();
  const session = sessions.find((s) => s.id === sessionId);
  const state = useVideoJobs(sessionId);
  const make = useMakeVideos({ sessionId });
  const loadError = useVideoJobsError(sessionId);
  const boardError = useBoardError(sessionId);
  const list = useRef<HTMLUListElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const route = useVideosRoute(sessionId);
  const [revealId, setRevealId] = useState<string | null>(null);
  const cardOf = (scriptId: string) =>
    list.current?.querySelector<HTMLElement>(`[data-video-card="${CSS.escape(scriptId)}"]`);
  const scrollTo = (card: HTMLElement) =>
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const sent = sentScripts(board?.scripts, session);
  const opened = route.video ? sent.find((s) => s.id === route.video) : undefined;
  useEffect(() => {
    if (!revealId || opened) return;
    const card = cardOf(revealId);
    if (!card) return;
    setRevealId(null);
    scrollTo(card);
    card.querySelector<HTMLElement>("[data-video-open]")?.focus({ preventScroll: true });
  });
  const openedId = opened?.id ?? null;
  useEffect(() => {
    if (openedId) top.current?.scrollIntoView({ block: "start" });
  }, [openedId]);
  if (!state && loadError) {
    return <LoadError error={loadError} onRetry={() => reloadVideoJobs(sessionId)} />;
  }
  if (!board && boardError) {
    return <LoadError error={boardError} onRetry={() => reloadBoard(sessionId)} />;
  }
  if (!board || !session || !state) return null;
  const subtitles = subtitlesWanted(session.settings);
  const progress = batchProgress(
    sent.map((s) => s.id),
    state.jobs,
    session.order,
  );
  const showFailed = (scriptId: string) => {
    const card = cardOf(scriptId);
    if (card) scrollTo(card);
  };

  const card = (script: Script, opening: VideoCardOpening & Pick<VideoCardProps, "onAnother">) => (
    <VideoCard
      key={script.id}
      sessionId={sessionId}
      script={script}
      number={scriptNumber(script)}
      job={state.jobs.get(script.id) ?? null}
      averages={state.averages}
      make={make}
      subtitles={subtitles}
      {...opening}
    />
  );
  const back = () => {
    if (opened) setRevealId(opened.id);
    route.back();
  };

  return (
    <div ref={top}>
      {opened ? (
        <ul ref={list}>
          {card(opened, {
            place: placeIn(sent, opened.id, route.show, back),
            onAnother: route.show,
          })}
        </ul>
      ) : (
        <Page className="pt-2">
          <SettingsStrip>
            <SubtitlesSwitch sessionId={sessionId} on={subtitles} />
            <SeriesModelsChip sessionId={sessionId} />
            {progress && <BatchProgress progress={progress} onShowFailed={showFailed} />}
          </SettingsStrip>
          <ul ref={list} className="flex flex-col gap-4">
            {sent.map((script) =>
              card(script, { onOpen: () => route.open(script.id), onAnother: setRevealId }),
            )}
          </ul>
        </Page>
      )}
      <BoardToast sessionId={sessionId} />
    </div>
  );
}

function sentScripts(scripts: Script[] | undefined, session: Session | undefined): Script[] {
  if (!scripts || !session) return [];
  const committed = committedIds(session, scripts);
  return finishedScripts(scripts).filter((s) => committed.includes(s.id));
}

function useVideosRoute(sessionId: string) {
  const navigate = useNavigate();
  const video = useSearch({ from: "/sessions/$sessionId/videos" }).video ?? null;
  const go = (search: { video?: string }, replace: boolean) =>
    void navigate({ to: "/sessions/$sessionId/videos", params: { sessionId }, search, replace });
  return {
    video,
    open: (scriptId: string) => go({ video: scriptId }, false),
    show: (scriptId: string) => go({ video: scriptId }, true),
    back: () => go({}, false),
  };
}

function SeriesModelsChip({ sessionId }: { sessionId: string }) {
  const { sessions, series } = useWorkspace();
  const { error, run } = useAction();
  const session = sessions.find((s) => s.id === sessionId);
  const current = series.find((s) => s.id === session?.seriesId);
  const prices = useSeriesPrices(current);
  if (!current) return null;
  const save = (models: SeriesModels) =>
    run(async () => {
      await api.invoke("series:update", { id: current.id, models });
      await refreshWorkspace();
    });
  const budgetAt =
    current.budget && prices
      ? { table: prices, usd: current.budget.usd, seconds: targetSecOf(current) }
      : null;
  const view = seriesModelsView(current.format, current.models, budgetAt);
  return (
    <span className="flex items-center gap-2">
      <ModelsChip
        value={current.models}
        onChange={save}
        followed={view.followed}
        kinds={view.kinds}
        pricing={view.pricing}
      />
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
  );
}

function SettingsStrip({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 -mt-2 mb-2 bg-background pt-2 pb-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-muted/50 px-3.5 py-2.5 text-xs">
        {children}
      </div>
    </div>
  );
}

interface BatchProgressCount {
  done: number;
  total: number;
  making: boolean;
  failed: string[];
  spent: string | null;
}

function orderSpent(order: VideoOrder | undefined, jobs: ReadonlyMap<string, VideoJob>) {
  if (!order) return null;
  const ordered = order.scriptIds.flatMap((id) => jobs.get(id) ?? []);
  if (!orderOpen(order) && !ordered.some(makingVideo)) return null;
  const spent = ordered.reduce((n, j) => n + spentUsd(j), 0);
  const most = orderOpen(order)
    ? `tối đa ${estimateText(order.maxUsd)}`
    : estimateText(usedUsd(order));
  return `Đã dùng ${formatCost(spent)} / ${most}`;
}

function batchProgress(
  sentIds: readonly string[],
  jobs: ReadonlyMap<string, VideoJob>,
  order: VideoOrder | undefined,
): BatchProgressCount | null {
  if (sentIds.length < 2) return null;
  const statusOf = (id: string) => jobs.get(id)?.status;
  return {
    done: sentIds.filter((id) => statusOf(id) === "done").length,
    total: sentIds.length,
    making: orderOpen(order) || [...jobs.values()].some(makingVideo),
    failed: sentIds.filter((id) => statusOf(id) === "failed"),
    spent: orderSpent(order, jobs),
  };
}

function BatchProgress({
  progress,
  onShowFailed,
}: {
  progress: BatchProgressCount;
  onShowFailed: (scriptId: string) => void;
}) {
  const shown = useRef<string | null>(null);
  const { done, total, making, failed, spent } = progress;
  if (!making && !failed.length) return null;
  const nextFailed = () => {
    const after = shown.current ? failed.indexOf(shown.current) + 1 : 0;
    const next = failed[after] ?? failed[0];
    if (!next) return;
    shown.current = next;
    onShowFailed(next);
  };
  return (
    <span className="ml-auto flex items-center gap-3">
      {failed.length > 0 && (
        <Button variant="outline" size="xs" onClick={nextFailed}>
          {failed.length} video lỗi
        </Button>
      )}
      {making && spent && <span className="text-muted-foreground tabular-nums">{spent}</span>}
      {making && (
        <span className="flex items-center gap-2 text-muted-foreground tabular-nums">
          Đã xong {done}/{total} video
          <span className="h-1 w-20 overflow-hidden rounded-full bg-border">
            <span
              className="block h-full bg-foreground"
              style={{ width: `${(done / total) * 100}%` }}
            />
          </span>
        </span>
      )}
    </span>
  );
}

function SubtitlesSwitch({ sessionId, on }: { sessionId: string; on: boolean }) {
  const { error, run } = useAction();
  const id = useId();
  return (
    <span className="flex items-center gap-2">
      <label htmlFor={id} className="cursor-pointer text-muted-foreground">
        Phụ đề
      </label>
      <Switch
        id={id}
        checked={on}
        onCheckedChange={(checked) =>
          run(() =>
            api.invoke("session:update", {
              id: sessionId,
              settings: { subtitles: checked ? null : false },
            }),
          )
        }
      />
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
  );
}

export function VideosToolbar({ sessionId }: { sessionId: string }) {
  const batch = useBatch(sessionId);
  const all = useAction();
  if (!batch) return null;
  const { stalled, stagingOfScript } = batch;
  const staging = stalled.filter((s) => stagingOfScript(s).status === "staging").length;
  const unstaged = stalled.filter((s) => stagingOfScript(s).canStage);
  const stageAll = () =>
    all.run(() => api.invoke("video:stage", { sessionId, scriptIds: unstaged.map((s) => s.id) }));
  const several = stalled.length > 1;
  const making = batch.sent.filter((s) => {
    const status = batch.jobOf(s.id)?.status;
    return status === "running" || status === "waiting";
  }).length;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2.5">
      {(making > 1 || orderOpen(batch.session.order)) && (
        <HoldButton
          tone="stop"
          ms={STOP_HOLD_MS}
          onHold={() => all.run(() => api.invoke("video:stop-all", { sessionId }))}
        >
          Dừng tất cả
        </HoldButton>
      )}
      {several && all.error && (
        <span className="text-xs text-destructive-foreground">{all.error}</span>
      )}
      {several && staging > 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">{stagingText(staging)}</span>
      )}
      {several && unstaged.length > 0 && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          {unstaged.length} video chưa dàn dựng
          <Button variant="outline" size="xs" onClick={stageAll}>
            Dàn dựng
          </Button>
        </span>
      )}
      <VideosBudget
        sessionId={sessionId}
        scriptIds={batch.sent.map((s) => s.id)}
        jobOf={batch.jobOf}
        scripts={scriptsOf(batch.order)}
      />
      <MakeAll sessionId={sessionId} batch={batch} />
    </div>
  );
}

function ModelsRow({
  job,
  series,
  onPick,
}: {
  job: VideoJob | null;
  series: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
}) {
  const followed = resolvedModels(series);
  const label = modelsLabel(job ? modelsOf(job) : followed);
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-muted-foreground">{MODELS_LABEL}</span>
      {!job || modelsOpen(job) ? (
        <ModelsMenu
          trigger={<InlineMenuTrigger label={`${MODELS_LABEL}: ${label}`} value={label} />}
          value={job?.ownModels}
          onPick={onPick}
          onClear={() => {
            for (const kind of MODEL_KIND_ORDER) if (job?.ownModels?.[kind]) onPick(kind, null);
          }}
          followLabel="Theo series"
          clearLabel="Theo series"
          followed={followed}
          kinds={kindsMade(!job?.speechReadOnly)}
        />
      ) : (
        <Menu>
          <InlineMenuTrigger label={`${MODELS_LABEL}: ${label}`} value={label} />
          <MenuPopup align="start" className="min-w-56">
            {usedModels(job).map((used) => (
              <MenuGroup key={used.kind}>
                <MenuGroupLabel>{used.label}</MenuGroupLabel>
                {used.names.map((name) => (
                  <div key={name} className="px-2.5 pb-1.5 text-sm">
                    {name}
                  </div>
                ))}
              </MenuGroup>
            ))}
            {job.modelsKept && (
              <p className="max-w-64 border-t px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
                {MODELS_KEPT}
              </p>
            )}
          </MenuPopup>
        </Menu>
      )}
    </span>
  );
}

const hasPlanTable = (job: VideoJob) => Boolean(job.live);

const minutes = (seconds: number) => `còn ~${Math.max(1, Math.round(seconds / 60))} phút`;

function stagingLine({ status, reasons }: ScriptStaging): string | null {
  if (status === "staging") return "Đang dàn dựng";
  if (status === "failed") return "Lỗi dàn dựng";
  if (status === "outdated" && reasons[0]) return OUTDATED_TEXT[reasons[0]];
  return null;
}

function statusLine(
  job: VideoJob | null,
  seconds: number,
  staging: ScriptStaging,
  averages: StepAverages,
  now: number,
): Fact[] {
  const stagingNow = stagingLine(staging);
  if (stagingNow) return [stagingNow];
  const length = formatSeconds(seconds);
  if (staging.canStage && staging.status === "none") {
    return ["Chưa dàn dựng", length];
  }
  if (!job || job.status === "idle") return [length];
  if (job.offline && (job.status === "running" || job.status === "waiting"))
    return [waitLine(job.offline)];
  const done = doneShots(job);
  const total = job.shots.length;
  switch (job.status) {
    case "waiting":
      return ["Chờ đến lượt"];
    case "done":
      return [job.recutError];
    case "review":
      return ["Xem cảnh chính"];
    case "stopped":
      if (job.atCeiling) return [`Cần thêm ${formatCost(job.atCeiling.neededUsd)} để xong`];
      return ["Đã dừng", `${done}/${total} cảnh`];
    case "failed": {
      const failed =
        job.shots.filter((s) => s.state === "failed").length +
        (job.segments ?? []).filter((s) => s.state === "failed").length;
      if (failed) return [`Lỗi ${failed} cảnh`, `${done}/${total} cảnh`];
      return [isNetworkMessage(job.error) ? "Mất kết nối" : `Lỗi: ${job.error ?? ""}`];
    }
  }
  const elapsed = timed(job) ? formatClock(totalSec(phaseSecNow(job, now))) : null;
  const left = minutes(remainingSec(job, averages, now));
  const phase = jobPhase(job);
  if (phase === "plan") return [PLAN_LABEL, elapsed, left];
  if (phase === "assemble" || phase === "done") return [elapsed];
  return [elapsed, left];
}

type Stage = {
  label: string;
  state: "done" | "now" | "next";
  count?: string;
  busy?: string;
  phases: readonly TimedPhase[];
};

const PLAN_LABEL = "Lên cảnh quay";

const ORDER: readonly string[] = ["frames", "speech", "shots", "assemble"];

const assembleLabel = (subtitles: boolean) => (subtitles ? "Ghép video và phụ đề" : "Ghép video");

const recutting = (job: VideoJob) => Boolean(job.recut && job.status === "done");

function stages(job: VideoJob, subtitles: boolean): Stage[] {
  const phase = recutting(job) ? "assemble" : jobPhase(job);
  const at = ORDER.indexOf(phase === "voice" ? "speech" : phase);
  const state = (name: string): Stage["state"] => {
    const i = ORDER.indexOf(name);
    return phase === "done" || i < at ? "done" : i === at ? "now" : "next";
  };
  const stills = job.frames.filter((f) => isGenerated(job) || f.kind === "product");
  const made = stills.filter((f) => f.file).length;
  const shots = job.shots.filter((s) => s.state === "done").length;
  const rendering = job.shots.filter((s) => s.state === "rendering").length;
  const segments = job.segments ?? [];
  const spoken = segments.filter((s) => s.state === "done").length;
  const speaking = segments.filter((s) => s.state === "rendering").length;
  const voice: Stage = {
    label: "Tạo lời nói",
    state: state("speech"),
    phases: ["speech", "voice"],
    count: `${spoken}/${segments.length}`,
    ...(speaking && state("speech") === "now" ? { busy: `${speaking} đang tạo` } : {}),
  };
  const swapped = voiceSwapStage(job, voice.state);
  const frames: Stage = {
    label: "Vẽ khung hình",
    state: state("frames"),
    phases: ["frames"],
    ...(stills.length ? { count: `${made}/${stills.length}` } : {}),
  };
  const voices = characterVoicesStage(job);
  const list: Stage[] = [
    frames,
    ...voices,
    voice,
    ...swapped,
    {
      label: "Quay cảnh",
      state: state("shots"),
      phases: ["shots"],
      count: `${shots}/${job.shots.length}`,
      ...(rendering && state("shots") === "now" ? { busy: `${rendering} đang quay` } : {}),
    },
    {
      label: assembleLabel(subtitlesBeingMade(job, subtitles)),
      state: state("assemble"),
      phases: ["assemble"],
      ...(job.assembleProgress !== undefined && state("assemble") === "now"
        ? { count: `${Math.round(job.assembleProgress * 100)}%` }
        : {}),
    },
  ];
  return stopsAfterStills(job) ? list.slice(0, 1 + voices.length) : list;
}

function voiceSwapStage(job: VideoJob, speech: Stage["state"]): Stage[] {
  const swaps = (job.segments ?? []).filter((s) => swapsTheVoice(job, s));
  if (!swaps.length) return [];
  const done = swaps.filter((s) => s.swap?.state === "done").length;
  const making = swaps.filter((s) => s.swap?.state === "rendering").length;
  return [
    {
      label: SWAP_LABEL,
      state: done === swaps.length ? "done" : speech,
      phases: [],
      count: `${done}/${swaps.length}`,
      ...(making ? { busy: `${making} đang tạo` } : {}),
    },
  ];
}

function characterVoicesStage(job: VideoJob): Stage[] {
  const made = (job.voices ?? []).filter((v) => v.toMake);
  if (!made.length) return [];
  const ready = made.filter((v) => v.ready).length;
  const making = job.status === "running" || made.some((v) => v.requestId && !v.ready && !v.error);
  return [
    {
      label: "Tạo giọng nhân vật",
      state: ready === made.length ? "done" : making ? "now" : "next",
      phases: [],
      count: `${ready}/${made.length}`,
    },
  ];
}

const stopsAfterStills = (job: VideoJob) =>
  Boolean(
    job.pause &&
      !job.reviewed &&
      job.shots.every((s) => s.state === "queued" || s.state === "planned"),
  );

function stageSec(spent: Partial<Record<TimedPhase, number>>, stage: Stage): number | null {
  const recorded = stage.phases.filter((p) => spent[p] !== undefined);
  return recorded.length ? recorded.reduce((n, p) => n + (spent[p] ?? 0), 0) : null;
}

function StatusFacts({
  job,
  seconds,
  staging,
  averages,
  className,
}: {
  job: VideoJob | null;
  seconds: number;
  staging: ScriptStaging;
  averages: StepAverages;
  className: string;
}) {
  const now = useNow(job?.status === "running");
  return <Facts parts={statusLine(job, seconds, staging, averages, now)} className={className} />;
}

function MakingSteps({ job, subtitles }: { job: VideoJob; subtitles: boolean }) {
  const now = useNow(job.status === "running");
  const spent = phaseSecNow(job, now);
  return (
    <ol className="mt-2 ml-7.5 flex flex-col gap-1 border-l border-border pl-3 text-xs tabular-nums">
      {stages(job, subtitles).map((stage) => (
        <li
          key={stage.label}
          className={cn(
            "flex items-center gap-1.5",
            stage.state === "done" && "text-muted-foreground/70",
            stage.state === "next" && "text-muted-foreground/40",
          )}
        >
          {stage.state === "done" ? (
            <Check className="size-3" aria-hidden />
          ) : (
            <span className="size-3" aria-hidden />
          )}
          {stage.state === "now" ? (
            <span className="shimmer-text">{stage.label}</span>
          ) : (
            <span>{stage.label}</span>
          )}
          {stage.count && <span className="text-muted-foreground">{stage.count}</span>}
          {stage.busy && <span className="text-muted-foreground">{stage.busy}</span>}
          {stage.state !== "next" && stageSec(spent, stage) !== null && (
            <span className="text-muted-foreground">
              {formatClock(stageSec(spent, stage) ?? 0)}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function MakingTime({ job, subtitles }: { job: VideoJob; subtitles: boolean }) {
  const spent = job.phaseSec;
  if (!spent) return null;
  const total = totalSec(spent);
  if (!(total > 0)) return null;
  const rows = [
    { label: PLAN_LABEL, sec: spent.plan },
    ...stages({ ...job, pause: false }, subtitles).map((stage) => ({
      label: stage.label,
      sec: stageSec(spent, stage) ?? undefined,
    })),
  ].filter((row) => row.sec !== undefined);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="flex cursor-default items-center gap-1 text-muted-foreground tabular-nums" />
        }
      >
        <Clock className="size-3" aria-hidden />
        {formatClock(total)}
      </TooltipTrigger>
      <TooltipPopup side="top" align="start" className="text-xs tabular-nums">
        <div className="flex flex-col gap-0.5">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-4">
              <span>{row.label}</span>
              <span>{formatClock(row.sec ?? 0)}</span>
            </div>
          ))}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

type VideoCardOpening =
  | { place: ListPlace; onOpen?: undefined }
  | { place?: undefined; onOpen: () => void };

type VideoCardProps = VideoCardOpening & {
  sessionId: string;
  script: Script;
  number: number;
  job: VideoJob | null;
  averages: StepAverages;
  make: ReturnType<typeof useMakeVideos>;
  subtitles: boolean;
  onAnother: (scriptId: string) => void;
};

function VideoCard({
  sessionId,
  script,
  number,
  job: saved,
  averages,
  make,
  subtitles,
  onAnother,
  place,
  onOpen,
}: VideoCardProps) {
  const { error, run } = useAction();
  const navigate = useNavigate();
  const seriesTargetSec = useSeriesTargetSec(sessionId);
  const bookends = useSessionBookends(sessionId);
  const places = useSeriesPlaces(sessionId);
  const job = saved && followSeriesModels(saved, make.models);
  const active = job?.status === "running" || job?.status === "waiting";
  const ids = { sessionId, scriptId: script.id };
  const stagingFailedBeforeSpending = Boolean(job && failedUnpaid(job));
  const staging = stagingOf(job, script, places);
  const stageThis = () =>
    run(() => api.invoke("video:stage", { sessionId, scriptIds: [script.id] }));
  const playhead = useRef(0);
  const oldWay = Boolean(job?.dubbed);
  const order = useWorkspace().sessions.find((s) => s.id === sessionId)?.order;
  const waitingInOrder = orderOpen(order) && unsettledIds(order).includes(script.id);

  const length = job?.status === "done" && job.final ? finishedLength(job) : null;
  const shownCost = job ? moneyText(paidSoFar(job)) : null;

  let cost: string | null = null;
  let costLeft: string | null = null;
  let action: ReactNode = null;
  if (staging.status === "staging") {
    action = (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        ~1–2 phút
      </span>
    );
  } else if (!job || job.status === "idle") {
    action = waitingInOrder ? null : job && readyToMake(job, script, places) ? (
      make.budgetUsd !== undefined && waitsForBudgetChoice(job, make.budgetUsd) ? (
        <OverBudgetChoices
          sessionId={sessionId}
          scriptId={script.id}
          usd={costToFinishUsd(job) ?? 0}
          fitted={Boolean(job.fitToBudget)}
        />
      ) : (
        <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
          {stopsForPreview(job) ? "Giữ để tạo các cảnh chính" : "Giữ để tạo video"}
          <ButtonPrice>{priceOfThisHold(job)}</ButtonPrice>
        </HoldButton>
      )
    ) : staging.canStage ? (
      <Button variant="outline" onClick={stageThis}>
        {STAGE_LABEL[staging.status]}
      </Button>
    ) : null;
  } else if (active) {
    const left = stillToPayUsd(job);
    cost = shownCost;
    costLeft = shownCost !== null && left !== null ? `còn ${estimateText(left)}` : null;
    action = (
      <HoldButton
        tone="stop"
        ms={STOP_HOLD_MS}
        hint={stillOwedHint(inFlightUsd(job))}
        onHold={() => run(() => api.invoke("video:stop", ids))}
      >
        Dừng
      </HoldButton>
    );
  } else if (job.atCeiling) {
    cost = shownCost;
    action = <AtCeilingActions ids={ids} neededUsd={job.atCeiling.neededUsd} run={run} />;
  } else if (make.budgetUsd !== undefined && waitsForBudgetChoice(job, make.budgetUsd)) {
    cost = shownCost;
    action = (
      <OverBudgetChoices
        sessionId={sessionId}
        scriptId={script.id}
        usd={priceWithSpentUsd(job)}
        fitted={false}
        stagesAgain={false}
      />
    );
  } else if (job.status === "review") {
    cost = hasPlanTable(job) ? null : shownCost;
    action = (
      <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
        Giữ để tạo video
        <ButtonPrice>{priceOfThisHold(job)}</ButtonPrice>
      </HoldButton>
    );
  } else if (job.status === "done") {
    cost = shownCost;
    action = (
      <Button variant="outline" onClick={() => run(() => api.invoke("video:save", ids))}>
        Tải xuống
      </Button>
    );
  } else if (stagingFailedBeforeSpending) {
    action = staging.canStage ? (
      <Button variant="outline" onClick={stageThis}>
        {STAGE_LABEL[staging.status]}
      </Button>
    ) : null;
  } else if (onlyRefusedLinesLeft(job)) {
    cost = shownCost;
  } else {
    cost = shownCost;
    action = (
      <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
        {stopsForPreview(job) ? "Giữ để tạo các cảnh chính" : "Giữ để tạo tiếp"}
        <ButtonPrice>{priceOfThisHold(job)}</ButtonPrice>
      </HoldButton>
    );
  }

  const fixOrTalk = Boolean(job && !oldWay && job.status !== "idle" && job.status !== "waiting");
  const restorable = Boolean(job && canRestore(job));
  const anotherTake = Boolean(job && !oldWay && job.status !== "idle");
  const usedSpeech = job ? modelsOf(job).speech : null;
  const speechChoices = MODEL_KINDS.find((k) => k.kind === "speech")?.models ?? [];
  const makeAnother = (speech: VideoModelId) =>
    run(async () => onAnother(await api.invoke("video:another", { ...ids, speech })));
  const menu = (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="icon-sm" aria-label="Thêm" />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem
          onClick={() =>
            run(async () => {
              const copy = await editAsNewVersion(sessionId, script.id);
              await navigate({
                to: "/sessions/$sessionId/scripts",
                params: { sessionId },
                search: { script: copy },
              });
            })
          }
        >
          <Pencil />
          Sửa kịch bản
        </MenuItem>
        {oldWay && (
          <MenuItem onClick={() => run(() => api.invoke("video:remake", ids))}>
            <RotateCw />
            Tạo lại video
          </MenuItem>
        )}
        {fixOrTalk && job && (
          <MenuItem onClick={() => mentionInChat(sessionId, [script.id])}>
            {canFix(job) ? <WandSparkles /> : <MessageSquarePlus />}
            {canFix(job) ? "Sửa video" : "Nhắc trong chat"}
          </MenuItem>
        )}
        {restorable && job && (
          <MenuItem onClick={() => run(() => api.invoke("video:restore", ids))}>
            <History />
            {previousIsNewer(job) ? "Bản sau" : "Bản trước"}
          </MenuItem>
        )}
        {anotherTake && (
          <>
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger>
                <Copy aria-hidden />
                <span className="flex-1 pr-3">Tạo bản khác</span>
              </MenuSubTrigger>
              <MenuPopup side="inline-end" align="start" className={SUBMENU_POPUP}>
                {inGroups(speechChoices).map((group, index) => (
                  <MenuGroup key={group.label ?? index}>
                    {group.label && <MenuGroupLabel>{group.label}</MenuGroupLabel>}
                    {group.models.map((model) => (
                      <MenuItem
                        key={model.id}
                        onClick={() => makeAnother(model.id as VideoModelId)}
                      >
                        {model.name}
                        {model.recommended && (
                          <span className="text-xs text-muted-foreground">{RECOMMENDED_LABEL}</span>
                        )}
                        {model.id === usedSpeech && (
                          <span className="ml-auto pl-4 text-xs text-muted-foreground">
                            đang dùng
                          </span>
                        )}
                      </MenuItem>
                    ))}
                  </MenuGroup>
                ))}
              </MenuPopup>
            </MenuSub>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
  return (
    <li
      data-video-card={script.id}
      className={cn(!place && "scroll-mt-16 rounded-xl border bg-card p-4")}
      {...agentWork(
        `staging:${script.id}`,
        staging.status === "staging" && (job?.planningSteps?.at(-1) ?? "Đọc kịch bản"),
      )}
    >
      {place ? (
        <OpenedHeader
          sessionId={sessionId}
          script={script}
          number={number}
          place={place}
          current="videos"
          previousLabel="Video trước"
          nextLabel="Video sau"
          marks={
            script.version && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                bản {script.version}
              </span>
            )
          }
          menu={menu}
        >
          {action}
        </OpenedHeader>
      ) : (
        <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="w-5 text-xs text-muted-foreground tabular-nums">#{number}</span>
          <h3 className="flex min-w-32 flex-1 items-baseline font-semibold">
            <button
              type="button"
              data-video-open={script.id}
              onClick={onOpen}
              className="-mx-1 min-w-0 cursor-pointer truncate rounded-md px-1 text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {script.title}
            </button>
            {script.version && (
              <span className="ml-1.5 shrink-0 text-xs font-normal text-muted-foreground">
                bản {script.version}
              </span>
            )}
          </h3>
          <VideoParts sessionId={sessionId} script={script} current="videos" />
          {action}
          {menu}
        </div>
      )}
      <div className={cn(place && "mx-auto max-w-5xl px-12 pt-2 pb-12")}>
        <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1 pl-7.5 text-xs">
          {oldWay ? (
            <span className="text-muted-foreground">{MADE_THE_OLD_WAY}</span>
          ) : (
            <ModelsRow
              job={job}
              series={make.models}
              onPick={(kind, id) => run(() => api.invoke("video:models", { ...ids, kind, id }))}
            />
          )}
          {job?.status === "done" && <MakingTime job={job} subtitles={subtitles} />}
          {length && <VideoLength length={length} />}
          {length && <BookendsNote bookends={bookends} />}
          {(job?.final || job?.previous?.final) && (
            <TempoMenu
              value={job.tempo}
              onChange={(tempo) => run(() => api.invoke("video:tempo", { ...ids, tempo }))}
            />
          )}
          <StatusFacts
            job={job}
            seconds={scriptSeconds(script, seriesTargetSec)}
            staging={staging}
            averages={averages}
            className={cn(
              "text-muted-foreground tabular-nums",
              (job?.status === "failed" || (job?.status === "done" && job.recutError)) &&
                "text-destructive-foreground",
            )}
          />
          {cost && !hasPlanTable(job as VideoJob) && (
            <Facts
              parts={[`Đã chi ${cost}`, costLeft]}
              className="text-muted-foreground tabular-nums"
            />
          )}
          {job?.offline && active && (
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={() => run(() => api.invoke("video:start", ids))}
            >
              <RotateCw />
              Thử lại
            </Button>
          )}
          {error && <span className="text-destructive-foreground">{error}</span>}
          {job?.dialogue && (
            <span className="ml-auto">
              <DialogueButton key={job.dialogue} job={job} />
            </span>
          )}
        </div>
        {job && <RefusedLines job={job} />}
        {job?.planningSteps && (job.planning || jobPhase(job) === "plan") && (
          <PlanningSteps steps={job.planningSteps} className="mt-2 ml-7.5" />
        )}
        {job &&
          (((job.status === "running" || job.status === "waiting") && jobPhase(job) !== "plan") ||
            recutting(job)) && <MakingSteps job={job} subtitles={subtitles} />}
        {job && hasPlanTable(job) && (!videoUntouched(job) || staging.status === "ready") && (
          <LivePlanFold job={job} />
        )}
        {job && job.status !== "idle" && (
          <JobBody job={job} number={number} run={run} playhead={playhead} />
        )}
      </div>
    </li>
  );
}

function RefusedLines({ job }: { job: VideoJob }) {
  const { error, run } = useAction();
  const [asking, setAsking] = useState<number | null>(null);
  const refused = refusedLines(job);
  if (!refused.length) return null;
  const suggest = (line: number) =>
    run(async () => {
      setAsking(line);
      try {
        const { text } = await api.invoke("video:suggest-words", {
          sessionId: job.sessionId,
          scriptId: job.scriptId,
          line,
        });
        requestScene({ scriptId: job.scriptId, line, ...(text ? { words: text } : {}) });
      } finally {
        setAsking(null);
      }
    });
  return (
    <div className="mt-1 flex flex-col gap-1 pl-7.5 text-xs">
      {refused.map((r) => (
        <div key={r.line} className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 text-destructive-foreground">{refusedLineText(r)}</span>
          <Button
            variant="outline"
            size="xs"
            disabled={asking !== null}
            onClick={() => suggest(r.line)}
          >
            {asking === r.line ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}
            Gợi ý lời khác
          </Button>
        </div>
      ))}
      {error && <span className="text-destructive-foreground">{error}</span>}
    </div>
  );
}

function DialogueButton({ job }: { job: VideoJob }) {
  const key = `${job.sessionId}/${job.scriptId}`;
  const heard = useHeard(key);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );
  const toggle = () => {
    markHeard(key);
    if (!audio.current) {
      audio.current = new Audio(
        mediaUrl.video(job.sessionId, job.scriptId, job.dialogue as string),
      );
      audio.current.onended = () => setPlaying(false);
      audio.current.onpause = () => setPlaying(false);
      audio.current.onplay = () => setPlaying(true);
    }
    const clip = audio.current;
    if (clip.paused) clip.play().catch(() => setPlaying(false));
    else clip.pause();
  };
  return (
    <Button variant="outline" size="xs" className={cn(!heard && "ring-out")} onClick={toggle}>
      {playing ? <Pause /> : <Play />}
      Lời thoại
    </Button>
  );
}

const REDO_TARGET_LABEL: Record<RedoTarget, string> = {
  voice: "Giọng",
  clip: "Video",
  picture: "Hình ảnh",
};

const isRedoTarget = (value: unknown): value is RedoTarget =>
  typeof value === "string" && value in REDO_TARGET_LABEL;

const segmentOfShot = (job: VideoJob, shot: JobShot) =>
  job.segments?.find((s) => s.id === shot.speech) ?? failedSegmentAt(job, shot.index);

function madeWith(job: VideoJob, shot: JobShot, kind: ModelKind): string {
  if (kind === "image") {
    const frame = frameFor(job, shot);
    return frame ? frameModelId(job, frame) : modelsOf(job).image;
  }
  if (kind === "speech") {
    const segment = segmentOfShot(job, shot);
    return segment ? (segment.model ?? speechChoice(job, segment)) : modelsOf(job).speech;
  }
  return shotModelId(job, shot);
}

const failedAt = (job: VideoJob, shot: JobShot) =>
  shot.state === "failed" || Boolean(failedSegmentAt(job, shot.index));

const retriedByAModel = (job: VideoJob, shot: JobShot) =>
  !failedVoiceAt(job, shot.index) &&
  (Boolean(failedSegmentAt(job, shot.index)) || madeByProvider(shot));

const retriesAReading = (job: VideoJob, shot: JobShot) => Boolean(failedVoiceAt(job, shot.index));

function otherModelOf(job: VideoJob, shot: JobShot): string | null {
  const models = modelsOf(job);
  const segment = shot.speech ? segmentOfShot(job, shot) : undefined;
  if (segment?.state === "done" && segment.model && segment.model !== models.speech) {
    return modelName("speech", segment.model);
  }
  if (shot.state === "done" && madeByProvider(shot) && shot.model && shot.model !== models.motion) {
    return modelName("motion", shot.model);
  }
  const frame = frameFor(job, shot);
  if (frame?.file && frame.source === "generated" && frame.model && frame.model !== models.image) {
    return modelName("image", frame.model);
  }
  return null;
}

function priceOf(job: VideoJob, change: FixChange): number | null {
  try {
    return fixPriceUsd(job, [change], new Date().toISOString());
  } catch {
    return null;
  }
}

function redoableShots(job: VideoJob): ReadonlySet<number> {
  if (!canFix(job)) return new Set();
  const priced = job.shots.filter((shot) =>
    redoTargets(job, shot).some((target) => priceOf(job, redoChange(job, shot, target)) !== null),
  );
  return new Set(priced.map((shot) => shot.index));
}

function JobBody({
  job,
  number,
  run,
  playhead,
}: {
  job: VideoJob;
  number: number;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  playhead: { current: number };
}) {
  const phase = jobPhase(job);
  const [picked, setPicked] = useState<number | null>(null);
  const [preview, setPreview] = useState<WordsPreview | null>(null);
  const [offered, setOffered] = useState<{ words: string; at: number } | null>(null);
  const sceneRequest = useSceneRequest(job.scriptId);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sceneRequest) return;
    sceneRequestTaken(sceneRequest);
    const scene = sceneToOpen(job, sceneRequest.line);
    if (scene === undefined) return;
    const { words } = sceneRequest;
    setOffered((o) => (words ? { words, at: (o?.at ?? 0) + 1 } : null));
    setPicked(scene);
    requestAnimationFrame(() => body.current?.scrollIntoView({ block: "center" }));
  }, [sceneRequest, job]);
  const url = (file: string) => mediaUrl.video(job.sessionId, job.scriptId, file);
  const redoable = useMemo(() => redoableShots(job), [job]);
  const pickable = (shot: JobShot) => failedAt(job, shot) || redoable.has(shot.index);
  const pickedShot = picked !== null ? job.shots[picked] : undefined;
  const selected = pickedShot && pickable(pickedShot) ? pickedShot : null;
  const thumbs = useRef(new Map<number, HTMLElement>());
  const [viewing, setViewing] = useState<{ at: number; from: number } | null>(null);
  const stills = stillsOf(job);
  const viewerImages: ViewerImage[] = stills.map((still) => ({
    url: url(still.file),
    label: `Cảnh ${still.shots.map((i) => i + 1).join(", ")}`,
    ...(still.model ? { note: still.model } : {}),
    origin: () => {
      const from = viewing && still.shots.includes(viewing.from) ? viewing.from : still.shots[0];
      return from === undefined ? null : (thumbs.current.get(from) ?? null);
    },
  }));
  const view = (shot: number) => {
    const at = stills.findIndex((still) => still.shots.includes(shot));
    if (at >= 0) setViewing({ at, from: shot });
  };
  const tiles = job.shots.map((shot) => (
    <ShotTile
      key={shot.index}
      job={job}
      shot={shot}
      selected={selected?.index === shot.index}
      again={preview?.scenes.includes(shot.index)}
      words={preview?.texts[shot.index]}
      onPick={
        pickable(shot) ? () => setPicked((p) => (p === shot.index ? null : shot.index)) : undefined
      }
      onView={() => view(shot.index)}
      thumbRef={(el) => {
        if (el) thumbs.current.set(shot.index, el);
        else thumbs.current.delete(shot.index);
      }}
    />
  ));
  const viewer = (
    <ImageViewer
      images={viewerImages}
      index={viewing?.at ?? null}
      onIndexChange={(at) => setViewing((v) => v && { ...v, at })}
      onClose={() => setViewing(null)}
    />
  );

  const bar = selected && (
    <RedoBar
      key={`${selected.index}:${offered?.at ?? 0}`}
      job={job}
      shot={selected}
      offered={offered?.words}
      number={number}
      run={run}
      onClose={() => setPicked(null)}
      onPreview={setPreview}
    />
  );
  const assembling = recutting(job) || (phase === "assemble" && job.status === "running");

  const previousVideoWhileFixRuns = job.status !== "done" ? job.previous?.final : undefined;
  const playable = job.final ?? previousVideoWhileFixRuns;
  const tempo = jobTempo(job);
  if (playable) {
    return (
      <div
        ref={body}
        className="mt-3.5 grid grid-cols-[minmax(0,320px)_1fr] items-start gap-4 max-md:grid-cols-1"
      >
        {/* biome-ignore lint/a11y/useMediaCaption: subtitles are burned into the video */}
        <video
          key={playable}
          ref={(video) => {
            if (video) playAtTempo(video, tempo);
          }}
          src={url(playable)}
          onLoadedMetadata={(e) => {
            playAtTempo(e.currentTarget, tempo);
            if (playhead.current < e.currentTarget.duration) {
              e.currentTarget.currentTime = playhead.current;
            }
          }}
          onTimeUpdate={(e) => {
            playhead.current = e.currentTarget.currentTime;
          }}
          controls
          playsInline
          preload="metadata"
          className={cn(PLAYER_FRAME, "w-full")}
        />
        <div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">{tiles}</div>
          {bar}
          {assembling && <AssembleBar job={job} />}
        </div>
        {viewer}
      </div>
    );
  }
  return (
    <>
      <div
        className={cn(
          "mt-3.5 grid gap-2",
          job.status === "review"
            ? "grid-cols-[repeat(auto-fill,minmax(132px,1fr))]"
            : "grid-cols-[repeat(auto-fill,minmax(96px,1fr))]",
        )}
      >
        {tiles}
      </div>
      {bar}
      {assembling && <AssembleBar job={job} />}
      {viewer}
    </>
  );
}

interface WordsPreview {
  scenes: number[];
  texts: Record<number, string>;
}

const nowIso = () => new Date().toISOString();

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function fixAttempt(job: VideoJob, changes: FixChange[]): { usd: number } | { error: string } {
  try {
    return { usd: fixPriceUsd(job, changes, nowIso()) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function previewOf(job: VideoJob, changes: FixChange[]): WordsPreview | null {
  try {
    const fixed = applyFix(job, changes, nowIso());
    const texts: Record<number, string> = {};
    for (const s of fixed.shots) {
      if (s.text !== job.shots[s.index]?.text) texts[s.index] = s.text;
    }
    return { scenes: fixScenes(job, changes, nowIso()), texts };
  } catch {
    return null;
  }
}

const lineSpeaks = (job: VideoJob, line: number) =>
  (job.segments ?? []).some((g) => g.line === line && g.state === "done");

export function sceneToOpen(job: VideoJob, line: number): number | undefined {
  const own = job.shots.filter((s) => s.lineIndex === line);
  const draft = draftOf(job, line);
  const scenes = draft ? (previewOf(job, wordChanges(job, line, draft.text))?.scenes ?? []) : [];
  const speaking = scenes.find((i) => job.shots[i]?.speech);
  return speaking ?? scenes[0] ?? (own.find((s) => s.speech) ?? own[0])?.index;
}

function useDraftSaving(job: VideoJob, line: number, words: string, on: boolean) {
  const { sessionId, scriptId } = job;
  const saved = draftOf(job, line)?.text ?? job.lines[line]?.text ?? "";
  const pending = useRef<string | null>(null);
  const save = useRef((text: string) =>
    api.invoke("video:draft-words", { sessionId, scriptId, line, text }).catch(() => undefined),
  );
  useEffect(() => {
    if (!on || cleanWords(words) === cleanWords(saved)) {
      pending.current = null;
      return;
    }
    pending.current = words;
    const timer = setTimeout(() => {
      pending.current = null;
      void save.current(words);
    }, 500);
    return () => clearTimeout(timer);
  }, [on, words, saved]);
  useEffect(
    () => () => {
      if (pending.current !== null) void save.current(pending.current);
    },
    [],
  );
}

function RedoBar({
  job,
  shot,
  number,
  run,
  onClose,
  onPreview,
  offered,
}: {
  job: VideoJob;
  shot: JobShot;
  number: number;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
  onPreview: (preview: WordsPreview | null) => void;
  offered?: string;
}) {
  const [note, setNote] = useState("");
  const failedSegment = failedSegmentAt(job, shot.index);
  const blocked = Boolean(failedSegment && lineBlocked(failedSegment));
  const retry = failedAt(job, shot) && !blocked;
  const reading = retry && retriesAReading(job, shot);
  const targets = retry || blocked ? (["clip"] as RedoTarget[]) : redoTargets(job, shot);
  const [target, setTarget] = useState<RedoTarget>(targets[0] ?? "clip");
  const kind = (retry || blocked) && failedSegment ? "speech" : redoKind(shot, target);
  const asksWish = retry ? !reading : !blocked && asksForWishAndModel(target);
  const choosesModel = retry ? retriedByAModel(job, shot) : !blocked && asksForWishAndModel(target);
  const [model, setModel] = useState<string>(() => madeWith(job, shot, kind));
  const line = shot.lineIndex;
  const asksWords = blocked || (!retry && wordsChangeable(job) && lineSpeaks(job, line));
  const current = job.lines[line]?.text ?? "";
  const [words, setWords] = useState(() => offered ?? draftOf(job, line)?.text ?? current);
  const wordsChanged = asksWords && cleanWords(words) !== cleanWords(current);
  useDraftSaving(job, line, words, asksWords);
  const wordsField = useRef<HTMLTextAreaElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => (wordsField.current ?? field.current)?.focus(), []);
  const ids = { sessionId: job.sessionId, scriptId: job.scriptId };
  const typed = asksWish ? note.trim() : "";
  const changesWith = (id?: string): FixChange[] => {
    if (blocked) return wordChanges(job, line, words);
    if (!wordsChanged) return [redoChange(job, shot, target, typed, id)];
    if (target === "picture") {
      return [...wordChanges(job, line, words), redoChange(job, shot, target, typed, id)];
    }
    return wordChanges(job, line, words, {
      ...(typed ? { note: typed } : {}),
      ...(id && kind === "speech" ? { model: id } : {}),
    });
  };
  const priceWith = (id?: string): number | null => {
    if (retry) {
      return retriedByAModel(job, shot) || reading
        ? retryPriceUsd(job, shot.index, typed, id)
        : null;
    }
    const attempt = fixAttempt(job, changesWith(id));
    return "usd" in attempt ? attempt.usd : null;
  };
  const chosenId = choosesModel ? model : undefined;
  const price = choosesModel ? priceWith(model) : reading || !retry ? priceWith() : null;
  const attempt = wordsChanged ? fixAttempt(job, changesWith(chosenId)) : null;
  const problem = attempt && "error" in attempt ? attempt.error : null;
  const preview = wordsChanged && !problem ? previewOf(job, changesWith(chosenId)) : null;
  const previewKey = JSON.stringify(preview);
  const latestPreview = useRef(preview);
  latestPreview.current = preview;
  useEffect(() => {
    onPreview(previewKey === "null" ? null : latestPreview.current);
  }, [previewKey, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);
  const pickTarget = (next: RedoTarget) => {
    setTarget(next);
    setModel(madeWith(job, shot, redoKind(shot, next)));
  };
  const send = () =>
    run(async () => {
      const chosen = choosesModel ? { model } : {};
      if (retry) {
        await api.invoke("video:retry-shot", {
          ...ids,
          shot: shot.index,
          ...(typed ? { note: typed } : {}),
          ...chosen,
        });
      } else {
        await api.invoke("video:fix", { ...ids, changes: changesWith(model) });
      }
      onClose();
    });
  const choices = MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [];
  return (
    <fieldset
      aria-label={`Video #${number}, cảnh ${shot.index + 1}`}
      className="sticky bottom-2 z-10 mt-2.5 flex w-fit max-w-full min-w-0 flex-col gap-1.5 rounded-lg border bg-popover p-1.5 shadow-sm"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      {asksWords && (
        <Textarea
          ref={wordsField}
          rows={1}
          value={words}
          onChange={(e) => setWords(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          className="field-sizing-content min-h-0 w-[min(28rem,80vw)] max-w-full text-sm"
          aria-label={`Lời thoại câu ${line + 1}`}
          title="Lời thoại"
        />
      )}
      {asksWish && (
        <Input
          ref={field}
          size="sm"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder="Muốn đổi gì? (không bắt buộc)"
          aria-label={`Cảnh ${shot.index + 1}: muốn đổi gì`}
        />
      )}
      {((!retry && !blocked) || choosesModel) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {!retry && !blocked && (
            <div className="flex items-center gap-1.5 pl-1">
              <span className="text-xs whitespace-nowrap text-muted-foreground">Làm lại</span>
              <Tabs
                value={target}
                onValueChange={(next) => {
                  if (isRedoTarget(next)) pickTarget(next);
                }}
              >
                <TabsList aria-label="Làm lại phần nào">
                  {targets.map((t) => (
                    <TabsTab key={t} value={t}>
                      {REDO_TARGET_LABEL[t]}
                    </TabsTab>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          )}
          {choosesModel && (
            <Menu>
              <MenuTrigger
                render={<SettingChip label={MODELS_LABEL} value={modelName(kind, model)} />}
              />
              <MenuPopup align="start" className={SUBMENU_POPUP}>
                <MenuRadioGroup value={model} onValueChange={(id) => setModel(String(id))}>
                  <ModelChoiceRows choices={choices} price={(id) => unitPriceLabel(kind, id)} />
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pl-1">
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          <Facts
            parts={[
              `Video #${number}`,
              preview ? capitalized(scenesText(preview.scenes)) : `Cảnh ${shot.index + 1}`,
            ]}
          />
        </span>
        {problem ? (
          <span className="text-xs text-destructive-foreground">{problem}</span>
        ) : blocked && !wordsChanged ? (
          <span className="text-xs text-muted-foreground">Đổi lời để tạo tiếp</span>
        ) : (
          (retry || price !== null) && (
            <HoldButton size="xs" tone="outline" onHold={send}>
              <RotateCw />
              {retry ? "Giữ để thử lại" : blocked ? "Giữ để tạo tiếp" : "Giữ để làm lại"}
              {price !== null && <ButtonPrice>~{formatCost(price)}</ButtonPrice>}
            </HoldButton>
          )
        )}
        <Button
          variant="ghost-muted"
          size="xs"
          onClick={() =>
            mentionInChat(
              job.sessionId,
              [job.scriptId],
              `Video #${number}, cảnh ${shot.index + 1}: `,
            )
          }
        >
          <MessageSquarePlus />
          Nhắc trong chat
        </Button>
      </div>
    </fieldset>
  );
}

interface Still {
  file: string;
  shots: number[];
  model?: string;
}

function stillsOf(job: VideoJob): Still[] {
  const stills: Still[] = [];
  for (const shot of job.shots) {
    const frame = frameFor(job, shot);
    const file = frame?.file;
    if (!frame || !file) continue;
    const still = stills.find((s) => s.file === file);
    if (still) {
      still.shots.push(shot.index);
      continue;
    }
    const model =
      frame.source === "generated" ? modelName("image", frameModelId(job, frame)) : undefined;
    stills.push({ file, shots: [shot.index], ...(model ? { model } : {}) });
  }
  return stills;
}

function AssembleBar({ job }: { job: VideoJob }) {
  return (
    <div className="mt-3.5 h-1 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full bg-foreground transition-[width] duration-500"
        style={{ width: `${(job.assembleProgress ?? 0) * 100}%` }}
      />
    </div>
  );
}

function Viewable({
  onView,
  className,
  children,
  ...pointer
}: {
  onView: () => void;
  className?: string;
  children: ReactNode;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  return (
    <div className={cn("group/view relative", className)} {...pointer}>
      {children}
      <button
        type="button"
        aria-label="Xem ảnh"
        title="Xem ảnh"
        className="absolute top-1 left-1 grid size-5 cursor-zoom-in place-items-center rounded-full bg-black/60 text-white opacity-0 outline-none group-focus-within/view:opacity-100 group-hover/view:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onView}
      >
        <Maximize2 className="size-3" aria-hidden />
      </button>
    </div>
  );
}

function ShotTile({
  job,
  shot,
  selected,
  again,
  words,
  onPick,
  onView,
  thumbRef,
}: {
  job: VideoJob;
  shot: JobShot;
  selected?: boolean;
  again?: boolean;
  words?: string;
  onPick?: () => void;
  onView: () => void;
  thumbRef: (el: HTMLElement | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const frame = frameFor(job, shot);
  const url = (file: string) => mediaUrl.video(job.sessionId, job.scriptId, file);
  const image = frame?.file ? url(frame.file) : null;
  const drawing = !frame?.file && job.status === "running" && jobPhase(job) === "frames";
  const failedSpeech = failedSegmentAt(job, shot.index);
  const speechFailed = Boolean(failedSpeech);
  const wordsRefused = Boolean(failedSpeech && lineBlocked(failedSpeech));
  const speaking = (job.segments ?? []).some(
    (s) =>
      s.state === "rendering" && s.swap?.state !== "stopped" && segmentAnchor(s) === shot.index,
  );
  const rendering = shot.state === "rendering" || speaking;
  const shotWork = `shot:${job.scriptId}:${shot.index}`;
  const number = (
    <span
      className={cn(
        "absolute top-1 left-1.5 text-2xs tabular-nums",
        image
          ? "text-white [text-shadow:0_1px_2px_#000] group-focus-within/view:opacity-0 group-hover/view:opacity-0"
          : "text-muted-foreground",
      )}
    >
      {shot.index + 1}
    </span>
  );
  const notes = sceneNotes(job, shot);
  const other = otherModelOf(job, shot);
  const labels = [readSegmentOf(job, shot) ? READ_LABEL : null, other].filter(
    (label): label is string => Boolean(label),
  );
  const topMarks = labels.length > 0 && (
    <span
      className={cn(
        "absolute top-5 left-1 flex max-w-[calc(100%-0.5rem)] flex-col items-start gap-0.5",
        image && "group-focus-within/view:opacity-0 group-hover/view:opacity-0",
      )}
    >
      {labels.map((label) => (
        <span
          key={label}
          title={label}
          className="max-w-full truncate rounded-full bg-black/60 px-1.5 py-0.5 text-2xs leading-none text-white"
        >
          {label}
        </span>
      ))}
    </span>
  );
  const notesMark = notes.length > 0 && <NotesMark notes={notes} />;
  const caption = (
    <span
      className={cn(
        "absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1.5 text-2xs leading-snug text-white",
        notesMark && "pr-6",
      )}
    >
      {words ?? shot.text}
    </span>
  );
  const againMark = again && (
    <span className="absolute top-1 right-1 z-[1] inline-flex items-center gap-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-2xs text-background">
      <RotateCw className="size-2.5" aria-hidden />
      Làm lại
    </span>
  );
  const reusedMark = (frame?.source === "material" || shot.reused) && (
    <span
      title="Lấy từ tư liệu của series"
      className={cn(
        "absolute top-1 right-1 rounded-full bg-black/60 px-1.5 py-0.5 text-2xs leading-none text-white",
        onPick && !selected && "group-hover/tile:hidden group-focus-visible/tile:hidden",
      )}
    >
      Dùng lại
    </span>
  );
  const redoMark = onPick && !selected && !again && (
    <span
      aria-hidden
      className="absolute top-1 right-1 hidden items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-2xs text-white group-hover/tile:inline-flex group-focus-visible/tile:inline-flex"
    >
      <RotateCw className="size-2.5" />
      Làm lại
    </span>
  );
  const base = cn(
    "relative block aspect-[9/16] w-full overflow-hidden rounded-[10px] border bg-muted",
    selected && "ring-2 ring-ring ring-offset-1 ring-offset-card",
    again && !selected && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-card",
  );

  if (job.packedAt && image) {
    return (
      <Viewable onView={onView}>
        <div className={base}>
          <img
            ref={thumbRef}
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
          {number}
          {topMarks}
          {reusedMark}
          {caption}
        </div>
        {notesMark}
      </Viewable>
    );
  }

  if (shot.state === "done" && shot.clip && !job.packedAt) {
    const play = () => void video.current?.play().catch(() => undefined);
    const pause = () => video.current?.pause();
    const main = (
      <button
        type="button"
        className={cn(base, "group/tile cursor-pointer text-left")}
        title={`Cảnh ${shot.index + 1}`}
        onFocus={play}
        onBlur={pause}
        aria-pressed={onPick ? Boolean(selected) : undefined}
        onClick={() => (onPick ? onPick() : video.current?.paused ? play() : pause())}
      >
        <video
          ref={(el) => {
            video.current = el;
            thumbRef(el);
          }}
          src={url(shot.clip)}
          poster={image ?? undefined}
          muted
          loop
          playsInline
          preload="none"
          className="size-full object-cover"
        />
        {number}
        {topMarks}
        {reusedMark}
        {redoMark}
        {againMark}
        {caption}
      </button>
    );
    return image ? (
      <Viewable onView={onView} onPointerEnter={play} onPointerLeave={pause}>
        {main}
        {notesMark}
      </Viewable>
    ) : (
      <div className="relative" onPointerEnter={play} onPointerLeave={pause}>
        {main}
        {notesMark}
      </div>
    );
  }

  if (!image) {
    return (
      <div
        className={cn(base, shot.end === undefined && "border-dashed", drawing && "shimmer")}
        {...agentWork(shotWork, drawing && `Vẽ cảnh ${shot.index + 1}`)}
      >
        {number}
        <span className="absolute inset-0 overflow-hidden px-1.5 pt-5 pb-1.5 text-2xs leading-snug text-muted-foreground">
          {shot.text}
        </span>
        {notesMark}
      </div>
    );
  }

  if (job.status === "review" && onPick) {
    return (
      <Viewable onView={onView}>
        <button
          type="button"
          className={cn(base, "group/tile cursor-pointer text-left")}
          title={`Cảnh ${shot.index + 1}`}
          aria-pressed={Boolean(selected)}
          onClick={onPick}
        >
          <img
            ref={thumbRef}
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
          {number}
          {topMarks}
          {reusedMark}
          {redoMark}
          {againMark}
          {caption}
        </button>
        {notesMark}
      </Viewable>
    );
  }

  return (
    <Viewable onView={onView}>
      <div
        className={cn(base, shot.state === "stopped" && "opacity-40")}
        {...agentWork(shotWork, rendering && `Quay cảnh ${shot.index + 1}`)}
      >
        <img
          ref={thumbRef}
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn("size-full object-cover", !rendering && "opacity-60 grayscale-[0.6]")}
        />
        {rendering && (
          <span className="absolute inset-0 animate-[shimmer_1.6s_linear_infinite] bg-[length:250%_100%] bg-[linear-gradient(100deg,transparent_30%,rgb(255_255_255/0.45)_50%,transparent_70%)]" />
        )}
        {number}
        {topMarks}
        {reusedMark}
        {caption}
        {(shot.state === "failed" || speechFailed) && onPick && (
          <span className="absolute inset-0 grid place-items-center bg-black/30">
            <Button variant="outline" size="xs" aria-pressed={Boolean(selected)} onClick={onPick}>
              {wordsRefused ? <Pencil /> : <RotateCw />}
              {wordsRefused ? "Đổi lời" : "Thử lại"}
            </Button>
          </span>
        )}
        {notesMark}
      </div>
    </Viewable>
  );
}

function NotesMark({ notes }: { notes: string[] }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<button type="button" />}
        aria-label={notes.join(" ")}
        className="absolute right-1 bottom-1 z-10 grid size-5 cursor-default place-items-center rounded-full bg-black/60 text-warning outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <TriangleAlert className="size-3" aria-hidden />
      </TooltipTrigger>
      <TooltipPopup side="top" align="end" className="max-w-64 space-y-1 text-xs">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </TooltipPopup>
    </Tooltip>
  );
}
