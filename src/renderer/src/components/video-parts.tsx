import type { Script } from "@shared/ipc";
import { partOpens, type VideoPart } from "@shared/video-parts";
import { Link } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useBoard } from "@/lib/board";
import { useStaging } from "@/lib/staging";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { BackToList, type ListPlace, StepThrough } from "./video-table";

const PART =
  "inline-flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-[calc(var(--control-radius)-2px)] px-2.5 font-medium text-xs outline-none transition-colors";
const OPENS =
  "cursor-pointer text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const SHOWN = "bg-popover text-foreground shadow-xs dark:bg-input";
const NOT_YET = "cursor-default text-muted-foreground opacity-50";

export function VideoParts({
  sessionId,
  script,
  current,
}: {
  sessionId: string;
  script: Script;
  current: VideoPart;
}) {
  const session = useWorkspace().sessions.find((s) => s.id === sessionId);
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const staging = useStaging(sessionId, script);
  if (!session || !board) return null;
  const opens = (part: VideoPart) => partOpens(part, script.id, session, board.scripts);
  if (!opens("staging") && !opens("videos")) return null;
  const job = jobs?.jobs.get(script.id);
  const making = opens("videos") && (job?.status === "running" || job?.status === "waiting");
  const className = (part: VideoPart, failed = false) =>
    cn(PART, OPENS, part === current && SHOWN, failed && "text-destructive-foreground");
  const working = <LoaderCircle aria-hidden className="size-3 animate-spin" />;
  const notYet = (name: string, why: string): ReactNode => (
    <span className={cn(PART, NOT_YET)} title={why} aria-disabled="true">
      {name}
    </span>
  );
  const shown = (part: VideoPart) => (part === current ? ("page" as const) : undefined);

  return (
    <nav
      aria-label="Các phần của video"
      className="inline-flex w-fit shrink-0 items-center gap-0.5 rounded-[var(--control-radius)] bg-muted p-0.5"
    >
      <Link
        to="/sessions/$sessionId/scripts"
        params={{ sessionId }}
        search={{ script: script.id }}
        aria-current={shown("scripts")}
        className={className("scripts")}
      >
        Kịch bản
      </Link>
      {opens("staging") ? (
        <Link
          to="/sessions/$sessionId/staging"
          params={{ sessionId }}
          search={{ video: script.id }}
          aria-current={shown("staging")}
          className={className("staging", staging.status === "failed")}
        >
          Dàn dựng
          {staging.status === "staging" && working}
        </Link>
      ) : (
        notYet("Dàn dựng", "Viết kịch bản trước")
      )}
      {opens("videos") ? (
        <Link
          to="/sessions/$sessionId/videos"
          params={{ sessionId }}
          search={{ video: script.id }}
          aria-current={shown("videos")}
          className={className("videos", job?.status === "failed")}
        >
          Video
          {making && working}
        </Link>
      ) : (
        notYet("Video", "Chưa tạo video")
      )}
    </nav>
  );
}

export function OpenedHeader({
  sessionId,
  script,
  number,
  place,
  current,
  previousLabel,
  nextLabel,
  marks,
  menu,
  children,
}: {
  sessionId: string;
  script: Script;
  number: number;
  place: ListPlace;
  current: VideoPart;
  previousLabel: string;
  nextLabel: string;
  marks?: ReactNode;
  menu: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="@container sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4">
      <BackToList place={place} />
      <h2 className="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          #{number}
        </span>
        {script.title ? (
          <span className="min-w-0 truncate font-semibold" data-selectable>
            {script.title}
          </span>
        ) : (
          <span className="shimmer h-3 w-40 self-center rounded bg-muted" />
        )}
        {marks}
      </h2>
      <div className="flex shrink-0 items-center gap-3 text-xs">{children}</div>
      <VideoParts sessionId={sessionId} script={script} current={current} />
      <span className="@max-xl:hidden flex items-center">
        <StepThrough place={place} previousLabel={previousLabel} nextLabel={nextLabel} />
      </span>
      {menu}
    </header>
  );
}
