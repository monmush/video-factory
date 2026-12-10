import { formatCost } from "@shared/credits";
import type { Script } from "@shared/ipc";
import { hasVideo } from "@shared/session-steps";
import type { VideoJob } from "@shared/video-job";
import { Link } from "@tanstack/react-router";
import { Clapperboard, LoaderCircle, MessageSquare } from "lucide-react";
import type { ScriptStaging } from "@/lib/staging";
import { cn } from "@/lib/utils";
import { STAGING_LINK, STAGING_OPENS_VIDEO } from "./menus";

export function RefMark() {
  return (
    <MessageSquare className="size-3 shrink-0 text-foreground" aria-label="Đang nhắc trong chat" />
  );
}

export function CardBadge({
  sessionId,
  scriptId,
  job,
  staging,
}: {
  sessionId: string;
  scriptId: string;
  job: VideoJob | null | undefined;
  staging: ScriptStaging;
}) {
  const label = STAGING_LINK[staging.status];
  if (label) {
    return (
      <Link
        to="/sessions/$sessionId/staging"
        params={{ sessionId }}
        search={STAGING_OPENS_VIDEO.has(staging.status) ? { video: scriptId } : {}}
        className={cn(
          "flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground hover:text-foreground",
          staging.status === "failed" && "text-destructive-foreground",
        )}
      >
        {staging.status === "staging" && <LoaderCircle className="size-3 animate-spin" />}
        {label}
      </Link>
    );
  }
  return job === undefined ? null : (
    <SentBadge sessionId={sessionId} scriptId={scriptId} job={job} />
  );
}

export function WorkBadge({ text, failed }: { text: string; failed?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground",
        failed && "text-destructive-foreground",
      )}
    >
      {!failed && <LoaderCircle className="size-3 animate-spin" />}
      {text}
    </span>
  );
}

export function ShortenBadge({ failed }: { failed: boolean }) {
  return <WorkBadge text={failed ? "Chưa rút gọn được" : "Đang rút gọn"} failed={failed} />;
}

function SentBadge({
  sessionId,
  scriptId,
  job,
}: {
  sessionId: string;
  scriptId: string;
  job: VideoJob | null;
}) {
  const label =
    !job || job.status === "idle"
      ? "Chờ tạo"
      : hasVideo(job)
        ? "Có video"
        : job.status === "review"
          ? "Chờ xem cảnh chính"
          : job.status === "stopped"
            ? "Video đã dừng"
            : job.status === "failed"
              ? "Video lỗi"
              : "Đang tạo video";
  return (
    <Link
      to="/sessions/$sessionId/videos"
      params={{ sessionId }}
      search={{ video: scriptId }}
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-2xs font-medium whitespace-nowrap text-muted-foreground hover:text-foreground",
        job?.status === "failed" && "text-destructive-foreground",
      )}
    >
      <Clapperboard className="size-3" />
      {label}
    </Link>
  );
}

export function OverBudgetPrice({ usd }: { usd: number | null }) {
  if (usd === null) return null;
  return <span className="whitespace-nowrap text-destructive-foreground">{formatCost(usd)}</span>;
}

export function ChangeMark({ mark }: { mark: Script["mark"] }) {
  if (!mark) return null;
  return (
    <span className="text-xs whitespace-nowrap text-muted-foreground">
      {mark === "new" ? "Mới" : "Vừa sửa"}
    </span>
  );
}

const PLACEHOLDER_BAR_WIDTHS = ["w-2/3", "w-full", "w-5/6", "w-11/12", "w-3/4"] as const;

export function Bars({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} role="status" aria-label="Đang viết">
      {PLACEHOLDER_BAR_WIDTHS.map((width) => (
        <div key={width} className={cn("shimmer h-3 rounded bg-muted", width)} />
      ))}
    </div>
  );
}
