import { scriptNumber } from "@shared/board";
import { spentUsd } from "@shared/cost/charges";
import { estimateText } from "@shared/cost/table";
import { formatCost } from "@shared/credits";
import type { IpcContract, Script, Session } from "@shared/ipc";
import { orderOpen, usedUsd, type VideoOrder } from "@shared/make-order";
import type { SeriesModels } from "@shared/models";
import { makingVideo } from "@shared/paid-work";
import { committedIds, finishedScripts } from "@shared/ready-check";
import { subtitlesWanted } from "@shared/recut";
import { seriesTargetSec as targetSecOf } from "@shared/series-guide";
import type { VideoJob } from "@shared/video-job";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { reloadBoard, useBoard, useBoardError } from "@/lib/board";
import { useAction } from "@/lib/use-action";
import { reloadVideoJobs, useVideoJobs, useVideoJobsError } from "@/lib/video-jobs";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { BoardToast } from "../board-notice";
import { scriptsOf, VideosBudget } from "../budget-bar";
import { useSeriesPrices } from "../budget-chip";
import { LoadError } from "../load-error";
import { MakeAll, useBatch } from "../make-all";
import { ModelsChip } from "../models-chip";
import { Page } from "../page";
import { stagingText, useMakeVideos } from "../ready-check";
import { Button } from "../ui/button";
import { HoldButton } from "../ui/hold-button";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { seriesModelsView } from "../video-model-menu";
import { placeIn } from "../video-table";
import { useListMotion } from "../wow/list-motion";
import type { VideoCardOpening, VideoCardProps } from "./card";
import { STOP_HOLD_MS, VideoCard } from "./card";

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
  useListMotion(list, !opened);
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
            <AutoFixSwitch sessionId={sessionId} on={Boolean(session.settings?.autoFixPictures)} />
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

type SettingsChange = NonNullable<IpcContract["session:update"]["args"][0]["settings"]>;

function SessionSwitch({
  sessionId,
  label,
  on,
  change,
}: {
  sessionId: string;
  label: string;
  on: boolean;
  change: (checked: boolean) => SettingsChange;
}) {
  const { error, run } = useAction();
  const id = useId();
  return (
    <span className="flex items-center gap-2">
      <label htmlFor={id} className="cursor-pointer text-muted-foreground">
        {label}
      </label>
      <Switch
        id={id}
        checked={on}
        onCheckedChange={(checked) =>
          run(() => api.invoke("session:update", { id: sessionId, settings: change(checked) }))
        }
      />
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
  );
}

function SubtitlesSwitch({ sessionId, on }: { sessionId: string; on: boolean }) {
  return (
    <SessionSwitch
      sessionId={sessionId}
      label="Phụ đề"
      on={on}
      change={(checked) => ({ subtitles: checked ? null : false })}
    />
  );
}

function AutoFixSwitch({ sessionId, on }: { sessionId: string; on: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span />}>
        <SessionSwitch
          sessionId={sessionId}
          label="Tự sửa ảnh"
          on={on}
          change={(checked) => ({ autoFixPictures: checked ? true : null })}
        />
      </TooltipTrigger>
      <TooltipPopup side="bottom" align="center" className="max-w-64 text-xs">
        Ảnh bị đánh dấu được làm lại một lần. Mỗi lần làm lại tốn thêm tiền một ảnh.
      </TooltipPopup>
    </Tooltip>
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
