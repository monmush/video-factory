import { boardOrder } from "@shared/board";
import { orderOpen } from "@shared/make-order";
import { openedVideo, type SessionStep, searchKeepingVideo } from "@shared/opened-video";
import { committedIds, finishedScripts } from "@shared/ready-check";
import { sessionSteps } from "@shared/session-steps";
import { stageable } from "@shared/staging-status";
import {
  Link,
  Outlet,
  useMatches,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowRight, Check, ChevronRight, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AssetPicker } from "@/components/asset-picker";
import { ScriptsBudget, scriptsOf } from "@/components/budget-bar";
import { DownloadStep, useHasDownloads } from "@/components/download-step";
import {
  OrderHold,
  type OrderVideos,
  ReadyCheckDialog,
  useMakeVideos,
  useSeriesPlaceIds,
} from "@/components/ready-check";
import { ScriptBoard } from "@/components/script-board";
import { StackToggle } from "@/components/stack-toggle";
import { StagingList, StagingToolbar } from "@/components/staging";
import { Button } from "@/components/ui/button";
import { VideosList, VideosToolbar } from "@/components/videos";
import { api } from "@/lib/api";
import { requestChatFocus, useBoard, useBoardView, useStacks } from "@/lib/board";
import { stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { NotFound } from "./not-found";

const SESSION_STEPS: SessionStep[] = ["scripts", "staging", "videos", "download"];

export function SessionLayout() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  const session = useWorkspace().sessions.find((s) => s.id === sessionId);
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const downloads = useHasDownloads(sessionId);
  const seriesPlace = useSeriesPlaces(sessionId);
  const { hidden } = useStacks(sessionId);
  const matches = useMatches();
  const onStep = (step: string) =>
    matches.some((m) => m.routeId === `/sessions/$sessionId/${step}`);
  const search = useSearch({ strict: false });
  const currentStep = SESSION_STEPS.find(onStep) ?? null;
  const opened = openedVideo(currentStep, search);
  const empty =
    !!board && boardOrder(board.scripts).length === 0 && !board.messages.some((m) => m.pending);
  const chatFocusedOnceFor = useRef<string | null>(null);
  useEffect(() => {
    if (!empty || chatFocusedOnceFor.current === sessionId) return;
    chatFocusedOnceFor.current = sessionId;
    if (document.activeElement instanceof HTMLTextAreaElement) return;
    requestChatFocus(sessionId);
  }, [empty, sessionId]);
  if (!session) return <NotFound />;

  const steps = sessionSteps(
    session,
    board?.scripts ?? [],
    jobs?.jobs ?? null,
    seriesPlace,
    hidden,
  );
  const keep = (step: SessionStep) =>
    searchKeepingVideo(step, opened, session, board?.scripts ?? []);
  const tab =
    "flex items-center gap-1.5 whitespace-nowrap rounded-none px-2.5 py-2.5 text-muted-foreground hover:text-foreground [&.active]:text-foreground [&.active]:shadow-[inset_0_-2px_var(--foreground)]";
  const disabledTab = cn(tab, "cursor-default opacity-50 hover:text-muted-foreground");
  const chevron = (
    <ChevronRight aria-hidden className="size-3.5 text-muted-foreground @max-3xl:hidden" />
  );

  return (
    <div data-own-scroll className="flex h-full flex-col">
      <div className="@container flex min-h-11 shrink-0 flex-wrap items-center gap-x-1 px-4">
        <nav aria-label="Tiến trình tạo video" className="flex items-center">
          <Link
            to="/sessions/$sessionId/scripts"
            params={{ sessionId }}
            search={keep("scripts")}
            activeOptions={{ includeSearch: false }}
            className={tab}
          >
            <StepLabel
              number={1}
              name="Kịch bản"
              count={steps.scripts > 0 ? String(steps.scripts) : null}
              done={steps.scriptsDone}
            />
          </Link>
          {chevron}
          {steps.stageable ? (
            <Link
              to="/sessions/$sessionId/staging"
              params={{ sessionId }}
              search={keep("staging")}
              activeOptions={{ includeSearch: false }}
              className={tab}
            >
              <StepLabel
                number={2}
                name="Dàn dựng"
                count={steps.unstarted > 0 ? `${steps.staged}/${steps.unstarted}` : null}
              />
              {steps.staging > 0 && (
                <LoaderCircle
                  aria-label="Đang dàn dựng"
                  className="size-3 animate-spin text-muted-foreground"
                />
              )}
            </Link>
          ) : (
            <span className={disabledTab} title="Viết kịch bản trước" aria-disabled="true">
              <StepLabel number={2} name="Dàn dựng" count={null} />
            </span>
          )}
          {chevron}
          {session.approvedAt ? (
            <Link
              to="/sessions/$sessionId/videos"
              params={{ sessionId }}
              search={keep("videos")}
              activeOptions={{ includeSearch: false }}
              className={tab}
            >
              <StepLabel
                number={3}
                name="Video"
                count={steps.sent > 0 ? `${steps.done}/${steps.sent}` : null}
              />
              {steps.waiting > 0 && (
                <span
                  role="img"
                  aria-label="Có video cần xem"
                  className="size-1.5 rounded-full bg-foreground"
                />
              )}
            </Link>
          ) : (
            <span className={disabledTab} title="Tạo video từ bước Dàn dựng" aria-disabled="true">
              <StepLabel number={3} name="Video" count={null} />
            </span>
          )}
          {chevron}
          {downloads ? (
            <Link
              to="/sessions/$sessionId/download"
              params={{ sessionId }}
              search={keep("download")}
              activeOptions={{ includeSearch: false }}
              className={tab}
            >
              <StepLabel number={4} name="Tải xuống" count={null} />
            </Link>
          ) : (
            <span className={disabledTab} aria-disabled="true">
              <StepLabel number={4} name="Tải xuống" count={null} />
            </span>
          )}
        </nav>
        <div className="ml-auto min-w-0 py-1.5">
          {onStep("scripts") && (
            <ScriptsToolbar
              key={sessionId}
              sessionId={sessionId}
              approved={Boolean(session.approvedAt)}
            />
          )}
          {onStep("staging") && <StagingToolbar key={sessionId} sessionId={sessionId} />}
          {onStep("videos") && <VideosToolbar key={sessionId} sessionId={sessionId} />}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <Outlet />
      </div>
    </div>
  );
}

function StepLabel({
  number,
  name,
  count,
  done,
}: {
  number: number;
  name: string;
  count: string | null;
  done?: boolean;
}) {
  return (
    <>
      <span className="grid size-[18px] place-items-center rounded-full border text-2xs tabular-nums">
        {done ? <Check aria-label="Xong" className="size-3" /> : number}
      </span>
      <span className="@max-3xl:[:not(.active)>&]:sr-only">{name}</span>
      {count && <span className="text-muted-foreground tabular-nums">{count}</span>}
    </>
  );
}

function ScriptsToolbar({ sessionId, approved }: { sessionId: string; approved: boolean }) {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const session = useWorkspace().sessions.find((s) => s.id === sessionId);
  const navigate = useNavigate();
  const [view] = useBoardView(sessionId);
  const opened = Boolean(useSearch({ from: "/sessions/$sessionId/scripts" }).script);
  const places = useSeriesPlaces(sessionId);
  const placeReady = places.reference !== null;
  const placeIds = useSeriesPlaceIds(sessionId);
  const make = useMakeVideos({ sessionId });
  const { hidden, stacked, canStack } = useStacks(sessionId);
  const [pickingPlace, setPickingPlace] = useState(false);
  const { error, run } = useAction();
  if (!board || !session) return null;
  const scripts = boardOrder(board.scripts);
  const writing = scripts.some((s) => s.status === "writing");
  const chatting = board.messages.some((m) => m.pending);
  const staging = finishedScripts(board.scripts).map((s) => ({
    id: s.id,
    ...stagingOf(jobs?.jobs.get(s.id), s, places),
  }));
  const toStage = staging.filter((s) => s.canStage && !hidden.has(s.id)).map((s) => s.id);
  const staged = staging.some((s) => s.status === "ready" || s.status === "staging");
  const committed = committedIds(session, board.scripts);
  const unsent = finishedScripts(board.scripts).filter(
    (s) => stageable(s) && !committed.includes(s.id) && !hidden.has(s.id),
  );
  const selected = unsent.filter((s) => view.selection.includes(s.id));
  const toOrder = (selected.length ? selected : unsent).map((s) => s.id);
  const busy = writing || chatting;
  const ordering = orderOpen(session.order);
  const stageAll = () =>
    run(async () => {
      if (placeReady) await api.invoke("video:stage", { sessionId, scriptIds: toStage });
      await navigate({ to: "/sessions/$sessionId/staging", params: { sessionId } });
    });
  const order: OrderVideos = async (scriptIds, shownMaxUsd) => {
    await api.invoke("video:order", { sessionId, scriptIds, shownMaxUsd });
    await navigate({ to: "/sessions/$sessionId/videos", params: { sessionId } });
  };
  const addPlaces = (environmentIds: string[]) =>
    run(async () => {
      await api.invoke("series:update", { id: session.seriesId, environmentIds });
      await refreshWorkspace();
    });

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canStack && !opened && <StackToggle on={stacked} />}
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      <ScriptsBudget
        sessionId={sessionId}
        scriptIds={unsent.map((s) => s.id)}
        scripts={scriptsOf(board.scripts)}
        disabled={busy}
      />
      {toStage.length > 0 || writing ? (
        <Button
          variant={toOrder.length > 0 ? "outline" : "default"}
          disabled={busy || toStage.length === 0}
          onClick={stageAll}
        >
          Dàn dựng{toStage.length > 0 && ` ${toStage.length}`}
          <span className="@max-3xl:hidden">kịch bản</span>
        </Button>
      ) : staged ? (
        <Button
          variant="outline"
          className="@max-3xl:hidden"
          render={<Link to="/sessions/$sessionId/staging" params={{ sessionId }} />}
        >
          Xem dàn dựng
          <ArrowRight />
        </Button>
      ) : (
        approved && (
          <Button
            variant="outline"
            className="@max-3xl:hidden"
            render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
          >
            Xem video
            <ArrowRight />
          </Button>
        )
      )}
      {toOrder.length > 0 &&
        (!placeReady ? (
          <Button onClick={() => setPickingPlace(true)}>Thêm bối cảnh</Button>
        ) : busy ? (
          <Button disabled>Tạo {toOrder.length} video</Button>
        ) : make.needsCheck(toOrder) ? (
          <Button disabled={ordering} onClick={() => make.open(toOrder)}>
            Tạo {toOrder.length} video
            <ArrowRight />
          </Button>
        ) : (
          <OrderHold
            sessionId={sessionId}
            scriptIds={toOrder}
            onOrder={order}
            disabled={ordering}
          />
        ))}
      <AssetPicker
        kind="environment"
        open={pickingPlace}
        onOpenChange={setPickingPlace}
        selected={placeIds}
        onConfirm={addPlaces}
      />
      <ReadyCheckDialog
        sessionId={sessionId}
        scope={make.scope ?? []}
        open={make.scope !== null}
        onOpenChange={(next) => {
          if (!next) make.close();
        }}
        onOrder={order}
      />
    </div>
  );
}

export function ScriptsPage() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  return <ScriptBoard key={sessionId} sessionId={sessionId} />;
}

export function StagingPage() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  return <StagingList key={sessionId} sessionId={sessionId} />;
}

export function VideosPage() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  return <VideosList key={sessionId} sessionId={sessionId} />;
}

export function DownloadPage() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  return <DownloadStep key={sessionId} sessionId={sessionId} />;
}
