import { boardOrder } from "@shared/board";
import { sessionSteps } from "@shared/session-steps";
import { partOpens, type VideoPart } from "@shared/video-parts";
import { Link, Outlet, useMatches, useParams, useSearch } from "@tanstack/react-router";
import { Check, ChevronRight, LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { DownloadStep, useHasDownloads } from "@/components/download-step";
import { ScriptBoard } from "@/components/script-board";
import { ScriptsToolbar } from "@/components/scripts-toolbar";
import { StagingList, StagingToolbar } from "@/components/staging";
import { VideosList, VideosToolbar } from "@/components/videos";
import { requestChatFocus, useBoard, useStacks } from "@/lib/board";
import { useSeriesPlaces } from "@/lib/staging";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { NotFound } from "./not-found";

export function SessionLayout() {
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  const session = useWorkspace().sessions.find((s) => s.id === sessionId);
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const downloads = useHasDownloads(sessionId);
  const seriesPlace = useSeriesPlaces(sessionId);
  const { hidden } = useStacks(sessionId);
  const matches = useMatches();
  const search: { script?: string; video?: string } = useSearch({ strict: false });
  const onStep = (step: string) =>
    matches.some((m) => m.routeId === `/sessions/$sessionId/${step}`);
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
  const opens = (part: VideoPart, id: string | undefined) =>
    Boolean(id && partOpens(part, id, session, board?.scripts ?? []));
  const oneVideo =
    (onStep("scripts") && opens("scripts", search.script)) ||
    (onStep("staging") && opens("scripts", search.video)) ||
    (onStep("videos") && opens("videos", search.video));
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
          <Link to="/sessions/$sessionId/scripts" params={{ sessionId }} className={tab}>
            <StepLabel
              number={1}
              name="Kịch bản"
              count={steps.scripts > 0 ? String(steps.scripts) : null}
              done={steps.scriptsDone}
            />
          </Link>
          {chevron}
          {steps.stageable ? (
            <Link to="/sessions/$sessionId/staging" params={{ sessionId }} className={tab}>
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
            <Link to="/sessions/$sessionId/videos" params={{ sessionId }} className={tab}>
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
            <Link to="/sessions/$sessionId/download" params={{ sessionId }} className={tab}>
              <StepLabel number={4} name="Tải xuống" count={null} />
            </Link>
          ) : (
            <span className={disabledTab} aria-disabled="true">
              <StepLabel number={4} name="Tải xuống" count={null} />
            </span>
          )}
        </nav>
        <div className="ml-auto min-w-0 py-1.5">
          {onStep("scripts") && !oneVideo && (
            <ScriptsToolbar
              key={sessionId}
              sessionId={sessionId}
              approved={Boolean(session.approvedAt)}
            />
          )}
          {onStep("staging") && !oneVideo && (
            <StagingToolbar key={sessionId} sessionId={sessionId} />
          )}
          {onStep("videos") && !oneVideo && <VideosToolbar key={sessionId} sessionId={sessionId} />}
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
