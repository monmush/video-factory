import { batchSpending } from "@shared/cost/batch-spending";
import { type BatchBudget, type BatchLine, batchTotal } from "@shared/cost/budget-batch";
import { formatCost } from "@shared/credits";
import type { ShortenReport } from "@shared/ipc";
import type { VideoJob } from "@shared/video-job";
import { LoaderCircle } from "lucide-react";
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
  const { error, run, fail } = useAction();
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  const over = total.over.filter((id) => !lineOf(budget, id)?.exact);
  const shorten = () =>
    run(async () => {
      const text = shortenReportText(
        await api.invoke("budget:shorten", { sessionId, scriptIds: over }),
      );
      if (text) fail(text);
    });
  return (
    <>
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      {over.length > 0 && (
        <span className="flex items-center gap-2 text-xs">
          {over.length} kịch bản vượt ngân sách
          <Button variant="outline" size="xs" disabled={disabled} onClick={shorten}>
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
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  return <TotalAgainstBudget label="Tổng" usd={total.usd} capUsd={total.capUsd} />;
}

const shortenReportText = (report: ShortenReport) =>
  report.notShortened.length ? `${report.notShortened.length} kịch bản chưa rút gọn được` : null;

function useFit(sessionId: string) {
  const { error, run, fail } = useAction();
  const [busy, setBusy] = useState(false);
  const bringIntoBudget = (scriptIds: string[]) =>
    run(async () => {
      setBusy(true);
      try {
        const report = await api.invoke("video:fit-budget", { sessionId, scriptIds });
        const text = shortenReportText(report);
        if (text) fail(text);
      } finally {
        setBusy(false);
      }
    });
  return { error, run, busy, bringIntoBudget };
}

export function StagingOverBudget({
  sessionId,
  scriptIds,
}: {
  sessionId: string;
  scriptIds: readonly string[];
}) {
  const budget = useBatchBudget(sessionId);
  const { error, busy, bringIntoBudget } = useFit(sessionId);
  if (!budget || scriptIds.length === 0) return null;
  const over = batchTotal(budget, scriptIds).over.filter((id) => lineOf(budget, id)?.exact);
  if (over.length === 0 && !error) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2.5 text-sm">
      {over.length > 0 && (
        <>
          <span>{over.length} video vượt ngân sách</span>
          <Button variant="outline" size="xs" disabled={busy} onClick={() => bringIntoBudget(over)}>
            {busy && <LoaderCircle className="animate-spin" />}
            Đưa cả {over.length} về ngân sách
          </Button>
        </>
      )}
      {error && <span className="text-destructive-foreground">{error}</span>}
    </div>
  );
}

export function OverBudgetChoices({
  sessionId,
  scriptId,
  usd,
  fitted,
  stagesAgain = true,
}: {
  sessionId: string;
  scriptId: string;
  usd: number;
  fitted: boolean;
  stagesAgain?: boolean;
}) {
  const { error, run, busy, bringIntoBudget } = useFit(sessionId);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-destructive-foreground tabular-nums">
        {fitted ? `Vẫn vượt, ${formatCost(usd)}` : formatCost(usd)}
      </span>
      {stagesAgain && (
        <Button
          variant="outline"
          size="xs"
          disabled={busy}
          onClick={() => bringIntoBudget([scriptId])}
        >
          {busy && <LoaderCircle className="animate-spin" />}
          Đưa về ngân sách
        </Button>
      )}
      <Button
        variant="outline"
        size="xs"
        disabled={busy}
        onClick={() => run(() => api.invoke("video:keep-over-budget", { sessionId, scriptId }))}
      >
        Giữ nguyên
      </Button>
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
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
  if (!line?.exact || !line.over || line.kept) return null;
  return (
    <OverBudgetChoices
      sessionId={sessionId}
      scriptId={scriptId}
      usd={line.usd}
      fitted={line.fitted}
    />
  );
}

export function VideosBudget({
  sessionId,
  scriptIds,
  jobOf,
}: {
  sessionId: string;
  scriptIds: readonly string[];
  jobOf: (scriptId: string) => VideoJob | undefined;
}) {
  const budget = useBatchBudget(sessionId);
  if (!budget || scriptIds.length === 0) return null;
  const made = batchSpending(
    scriptIds.map((id) => ({ priceUsd: lineOf(budget, id)?.usd ?? 0, job: jobOf(id) })),
    budget.budgetUsd,
  );
  return (
    <>
      {made.settled && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {made.done} video xong, {made.inside} video trong ngân sách
        </span>
      )}
      <TotalAgainstBudget label="Tổng" usd={made.totalUsd} capUsd={made.capUsd} />
    </>
  );
}
