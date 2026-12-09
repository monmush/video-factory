import {
  type BatchBudget,
  type BatchLine,
  batchTotal,
  madeAgainstBudget,
} from "@shared/cost/budget-batch";
import { formatCost } from "@shared/credits";
import type { VideoJob } from "@shared/video-job";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useBoard } from "@/lib/board";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "./ui/button";

export function useBatchBudget(sessionId: string): BatchBudget | null {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const workspace = useWorkspace();
  const [budget, setBudget] = useState<BatchBudget | null>(null);
  useEffect(() => {
    if (!board || !jobs || !workspace) return;
    let current = true;
    api
      .invoke("budget:batch", sessionId)
      .then((next) => current && setBudget(next))
      .catch(() => current && setBudget(null));
    return () => {
      current = false;
    };
  }, [sessionId, board, jobs, workspace]);
  return budget;
}

export const lineOf = (budget: BatchBudget | null, scriptId: string): BatchLine | null =>
  budget?.lines.find((l) => l.scriptId === scriptId) ?? null;

function TotalAgainstBudget({
  label,
  usd,
  capUsd,
}: {
  label: string;
  usd: number;
  capUsd: number;
}) {
  const over = usd > capUsd;
  return (
    <span className="flex min-w-40 flex-col gap-1 text-xs tabular-nums">
      <span className={cn("text-muted-foreground", over && "text-destructive-foreground")}>
        {label} {formatCost(usd)} trên {formatCost(capUsd)}
      </span>
      <span className="h-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full bg-primary", over && "bg-destructive")}
          style={{ width: `${Math.min(100, capUsd > 0 ? (usd / capUsd) * 100 : 0)}%` }}
        />
      </span>
    </span>
  );
}

export function ScriptsBudget({
  sessionId,
  scriptIds,
  disabled,
}: {
  sessionId: string;
  scriptIds: readonly string[];
  disabled?: boolean;
}) {
  const budget = useBatchBudget(sessionId);
  const { error, run } = useAction();
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  const over = total.over.filter((id) => !lineOf(budget, id)?.exact);
  return (
    <>
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      {over.length > 0 && (
        <span className="flex items-center gap-2 text-xs">
          {over.length} kịch bản vượt ngân sách
          <Button
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => run(() => api.invoke("budget:shorten", { sessionId, scriptIds: over }))}
          >
            Rút gọn
          </Button>
        </span>
      )}
      <TotalAgainstBudget label="Khoảng" usd={total.usd} capUsd={total.capUsd} />
    </>
  );
}

export function StagingBudget({
  sessionId,
  scriptIds,
}: {
  sessionId: string;
  scriptIds: readonly string[];
}) {
  const budget = useBatchBudget(sessionId);
  const { error, run } = useAction();
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  const over = total.over.filter((id) => lineOf(budget, id)?.exact);
  return (
    <>
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      {over.length > 0 && (
        <span className="flex items-center gap-2 text-xs">
          {over.length} video vượt ngân sách
          <Button
            variant="outline"
            size="xs"
            onClick={() =>
              run(() => api.invoke("video:fit-budget", { sessionId, scriptIds: over }))
            }
          >
            Đưa cả {over.length} về ngân sách
          </Button>
        </span>
      )}
      <TotalAgainstBudget label="Tổng" usd={total.usd} capUsd={total.capUsd} />
    </>
  );
}

export function OverBudgetActions({
  sessionId,
  scriptId,
  line,
}: {
  sessionId: string;
  scriptId: string;
  line: BatchLine | null;
}) {
  const { error, run } = useAction();
  if (!line?.exact || !line.over || line.kept) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-destructive-foreground tabular-nums">{formatCost(line.usd)}</span>
      <Button
        variant="outline"
        size="xs"
        onClick={() =>
          run(() => api.invoke("video:fit-budget", { sessionId, scriptIds: [scriptId] }))
        }
      >
        Đưa về ngân sách
      </Button>
      <Button
        variant="outline"
        size="xs"
        onClick={() => run(() => api.invoke("video:keep-over-budget", { sessionId, scriptId }))}
      >
        Giữ nguyên
      </Button>
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
  );
}

export function VideosBudget({
  sessionId,
  jobs,
}: {
  sessionId: string;
  jobs: readonly VideoJob[];
}) {
  const budget = useBatchBudget(sessionId);
  if (!budget || jobs.length === 0) return null;
  const made = madeAgainstBudget(jobs, budget.budgetUsd);
  return (
    <>
      {made.settled && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {made.done} video xong, {made.inside} video trong ngân sách
        </span>
      )}
      <TotalAgainstBudget label="Đã chi" usd={made.spentUsd} capUsd={made.capUsd} />
    </>
  );
}
