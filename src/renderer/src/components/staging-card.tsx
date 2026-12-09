import { formatSeconds } from "@shared/board";
import type { BatchBudget } from "@shared/cost/budget-batch";
import type { Script } from "@shared/ipc";
import { scriptSeconds } from "@shared/pace";
import { type StagingFacts, stagingFacts } from "@shared/staging-facts";
import { OUTDATED_TEXT } from "@shared/staging-status";
import type { VideoJob } from "@shared/video-job";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis, LoaderCircle, MessageSquarePlus, Pencil, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { addRefs, requestCardFocus, requestChatFocus } from "@/lib/board";
import type { ScriptStaging } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useSeriesTargetSec } from "@/lib/workspace";
import { agentWork } from "@/lib/wow-mode";
import { lineOf, OverBudgetActions } from "./budget-bar";
import { type Fact, Facts } from "./facts";
import type { Batch } from "./make-all";
import { StagingPrice } from "./staging-price";
import { Button } from "./ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";

function statusLine(
  script: Script,
  seconds: number,
  job: VideoJob | undefined,
  staging: ScriptStaging,
): Fact[] {
  const length = formatSeconds(seconds);
  if (script.changing === "length") return ["Đang rút gọn"];
  if (script.notShortened) return ["Chưa rút gọn được"];
  switch (staging.status) {
    case "staging":
      return ["Đang dàn dựng", "~1–2 phút"];
    case "outdated":
      return [staging.reasons[0] ? OUTDATED_TEXT[staging.reasons[0]] : length];
    case "failed":
      return [job?.error ? `Lỗi dàn dựng: ${job.error}` : "Lỗi dàn dựng"];
    default:
      return ["Chưa dàn dựng", length];
  }
}

const generatedText = (facts: StagingFacts): string | null => {
  if (facts.speakingSec === null || facts.movingSec === null) return null;
  const parts = [
    facts.speakingSec ? `${facts.speakingSec} giây nói` : "",
    facts.movingSec ? `${facts.movingSec} giây động` : "",
  ].filter(Boolean);
  return parts.length ? `Cần tạo ${parts.join(", ")}` : null;
};

export function factLines(facts: StagingFacts, seconds: number): string[] {
  return [
    `${facts.scenes} cảnh, khoảng ${formatSeconds(seconds)}`,
    `${facts.onScreen} khung hình, ${facts.newPictures} ảnh mới`,
    generatedText(facts) ?? "",
  ].filter(Boolean);
}

const STAGE_ACTION: Partial<Record<ScriptStaging["status"], string>> = {
  none: "Dàn dựng",
  outdated: "Cập nhật",
  failed: "Thử lại",
};

export function useCard(
  sessionId: string,
  script: Script,
  batch: Batch,
  budget: BatchBudget | null,
  placeReady: boolean,
) {
  const { error, run } = useAction();
  const seriesTargetSec = useSeriesTargetSec(sessionId);
  const job = batch.jobOf(script.id);
  const staging = batch.stagingOfScript(script);
  const ids = { sessionId, scriptId: script.id };
  const stage = (again = false) =>
    run(() =>
      api.invoke("video:stage", { sessionId, scriptIds: [script.id], ...(again ? { again } : {}) }),
    );
  const seconds = scriptSeconds(script, seriesTargetSec);
  const ready = staging.status === "ready" && job && script.changing !== "length" ? job : null;
  const facts = ready ? stagingFacts(ready) : null;
  const viewable = job?.plan && !job.planning && staging.status !== "none" ? job : null;

  let action: ReactNode = null;
  const stageLabel = placeReady && !script.changing && STAGE_ACTION[staging.status];
  if (script.changing === "length") {
    action = <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" />;
  } else if (stageLabel) {
    action = (
      <Button variant="outline" size="sm" onClick={() => stage()}>
        {stageLabel}
      </Button>
    );
  } else if (staging.status === "staging") {
    action = (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        <Button
          variant="ghost-muted"
          size="xs"
          onClick={() => run(() => api.invoke("video:stage-stop", ids))}
        >
          Dừng
        </Button>
      </span>
    );
  }
  const status = (
    <Facts
      parts={statusLine(script, seconds, job, staging)}
      className={cn(
        "text-xs text-muted-foreground tabular-nums",
        (staging.status === "failed" || (script.notShortened && !script.changing)) &&
          "text-destructive-foreground",
      )}
    />
  );
  const line = lineOf(budget, script.id);
  const price = ready && (
    <StagingPrice job={ready} line={line} budgetUsd={budget?.budgetUsd ?? null} />
  );
  const overBudget = ready && (
    <OverBudgetActions sessionId={sessionId} scriptId={script.id} line={line} priceShown />
  );
  return {
    job,
    staging,
    ready,
    facts,
    viewable,
    seconds,
    error,
    action,
    status,
    price,
    overBudget,
    stage,
  };
}

export function CardMenu({
  sessionId,
  script,
  canRestage,
  onRestage,
}: {
  sessionId: string;
  script: Script;
  canRestage: boolean;
  onRestage: () => void;
}) {
  const navigate = useNavigate();
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="icon-sm" aria-label="Thêm" />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        {canRestage && (
          <MenuItem onClick={onRestage}>
            <RotateCw />
            Dàn dựng lại
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            addRefs(sessionId, [script.id]);
            requestChatFocus(sessionId);
          }}
        >
          <MessageSquarePlus />
          Nhắc trong chat
        </MenuItem>
        <MenuItem
          onClick={() => {
            requestCardFocus(sessionId, script.id);
            void navigate({ to: "/sessions/$sessionId/scripts", params: { sessionId } });
          }}
        >
          <Pencil />
          Sửa kịch bản
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function Title({ script, number }: { script: Script; number: number }) {
  return (
    <>
      <span className="text-xs text-muted-foreground tabular-nums">#{number}</span>
      <span className="line-clamp-2 min-w-0 text-base font-semibold leading-snug text-balance">
        {script.title}
        {script.version && (
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
            bản {script.version}
          </span>
        )}
      </span>
    </>
  );
}

export const planningWork = (script: Script, staging: ScriptStaging, job: VideoJob | undefined) =>
  agentWork(
    `staging:${script.id}`,
    staging.status === "staging" && (job?.planningSteps?.at(-1) ?? "Đọc kịch bản"),
  );
