import { boardOrder } from "@shared/board";
import { batchSpending } from "@shared/cost/batch-spending";
import {
  type BatchBudget,
  type BatchLine,
  batchTotal,
  fitsByStagingAgain,
  priceWithSpentUsd,
  waitsForBudgetChoice,
} from "@shared/cost/budget-batch";
import { formatCost } from "@shared/credits";
import type { Script, ShortenReport } from "@shared/ipc";
import type { VideoJob } from "@shared/video-job";
import { LoaderCircle } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useBoard } from "@/lib/board";
import { showBoardNotice } from "@/lib/board-notice";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { Button } from "./ui/button";
import { ButtonPrice, HoldButton } from "./ui/hold-button";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";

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

export const overBudgetOnCard = (line: BatchLine | null): line is BatchLine =>
  Boolean(line?.over && !line.kept);

const CloseMeter = createContext<() => void>(() => {});

function BudgetMeter({
  usd,
  capUsd,
  count,
  children,
}: {
  usd: number;
  capUsd: number;
  count: number;
  children: ReactNode;
}) {
  const over = usd > capUsd + 0.005;
  const filled = Math.min(100, capUsd > 0 ? (usd / capUsd) * 100 : 0);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={count > 0 ? `Ngân sách, ${count} mục vượt` : "Ngân sách"}
            className={cn(
              "flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--control-radius)] px-2 text-xs whitespace-nowrap tabular-nums outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-accent/50",
              over ? "text-destructive-foreground" : "text-muted-foreground",
            )}
          />
        }
      >
        <span className="flex flex-col gap-1">
          <span>
            {formatCost(usd)}
            <span className="@max-md:hidden"> / {formatCost(capUsd)}</span>
          </span>
          <span className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                "block h-full rounded-full",
                over ? "bg-destructive" : "bg-muted-foreground/50",
              )}
              style={{ width: `${filled}%` }}
            />
          </span>
        </span>
        {count > 0 && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.625rem] leading-none font-medium text-white">
            {count}
          </span>
        )}
      </PopoverTrigger>
      <PopoverPopup
        side="bottom"
        align="end"
        className="w-[26rem]"
        initialFocus={(openedBy) => openedBy === "keyboard"}
      >
        <div className="-mx-1 flex max-h-[min(36rem,70vh)] flex-col gap-3 overflow-y-auto px-1 text-sm">
          <CloseMeter.Provider value={() => setOpen(false)}>{children}</CloseMeter.Provider>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function Summary({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}

function AllAction({ children }: { children: ReactNode }) {
  return <div className="flex justify-end">{children}</div>;
}

function OverRow({
  number,
  script,
  children,
}: {
  number: number;
  script: Script | undefined;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-1.5 border-t pt-2.5">
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="text-xs text-muted-foreground tabular-nums">#{number}</span>
        <span className="min-w-0 truncate">{script?.title || script?.hook || "Kịch bản"}</span>
      </span>
      {children}
    </li>
  );
}

const shortenedText = (report: ShortenReport) =>
  report.shortened.length > 1
    ? `Đã rút gọn ${report.shortened.length} kịch bản`
    : "Đã rút gọn kịch bản";

function shortenNotice(sessionId: string, report: ShortenReport) {
  if (!report.shortened.length) return;
  const versionOf = new Map(report.newVersions.map((v) => [v.sourceId, v.versionId]));
  showBoardNotice(sessionId, {
    text: shortenedText(report),
    undoMany: report.shortened.map((id) => versionOf.get(id) ?? id),
  });
}

function useShorten(sessionId: string) {
  const closeMeter = useContext(CloseMeter);
  const [busy, setBusy] = useState(false);
  const shorten = async (scriptIds: string[]) => {
    closeMeter();
    setBusy(true);
    try {
      shortenNotice(sessionId, await api.invoke("budget:shorten", { sessionId, scriptIds }));
    } catch (error) {
      showBoardNotice(sessionId, { text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, shorten };
}

function useFit(sessionId: string) {
  const closeMeter = useContext(CloseMeter);
  const { error, run } = useAction();
  const [busy, setBusy] = useState(false);
  const bringIntoBudget = async (scriptIds: string[]) => {
    closeMeter();
    setBusy(true);
    try {
      await api.invoke("video:fit-budget", { sessionId, scriptIds });
    } catch (error) {
      showBoardNotice(sessionId, { text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  return { error, run, busy, bringIntoBudget };
}

export interface ScriptsOf {
  scriptOf: (id: string) => Script | undefined;
  numberOf: (id: string) => number;
}

export function scriptsOf(scripts: Script[]): ScriptsOf {
  const ordered = boardOrder(scripts);
  return {
    scriptOf: (id) => scripts.find((s) => s.id === id),
    numberOf: (id) => ordered.findIndex((s) => s.id === id) + 1,
  };
}

function OverLines({
  sessionId,
  budget,
  over,
  scripts,
  disabled,
}: {
  sessionId: string;
  budget: BatchBudget;
  over: readonly string[];
  scripts: ScriptsOf;
  disabled?: boolean | undefined;
}) {
  const estimated = over.filter((id) => !lineOf(budget, id)?.exact);
  const staged = over.filter((id) => lineOf(budget, id)?.exact);
  const shortening = useShorten(sessionId);
  const fitting = useFit(sessionId);
  if (over.length === 0) return null;
  return (
    <>
      {estimated.length > 1 && (
        <AllAction>
          <Button
            variant="outline"
            size="xs"
            disabled={disabled || shortening.busy}
            onClick={() => shortening.shorten(estimated)}
          >
            {shortening.busy && <LoaderCircle className="animate-spin" />}
            Rút gọn cả {estimated.length}
          </Button>
        </AllAction>
      )}
      {staged.length > 1 && (
        <AllAction>
          <Button
            variant="outline"
            size="xs"
            disabled={fitting.busy}
            onClick={() => fitting.bringIntoBudget(staged)}
          >
            {fitting.busy && <LoaderCircle className="animate-spin" />}
            Đưa cả {staged.length} về ngân sách
          </Button>
        </AllAction>
      )}
      <ul className="flex flex-col gap-2.5">
        {over.map((id) => {
          const line = lineOf(budget, id);
          if (!line) return null;
          return (
            <OverRow key={id} number={scripts.numberOf(id)} script={scripts.scriptOf(id)}>
              {line.exact ? (
                <OverBudgetChoices
                  sessionId={sessionId}
                  scriptId={id}
                  usd={line.usd}
                  fitted={line.fitted}
                />
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-destructive-foreground tabular-nums">
                    Khoảng {formatCost(line.usd)}
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={disabled || shortening.busy}
                    onClick={() => shortening.shorten([id])}
                  >
                    Rút gọn
                  </Button>
                </span>
              )}
            </OverRow>
          );
        })}
      </ul>
    </>
  );
}

const perVideo = (budget: BatchBudget) => `ngân sách ${formatCost(budget.budgetUsd)} mỗi video`;

export function ScriptsBudget({
  sessionId,
  scriptIds,
  scripts,
  disabled,
}: {
  sessionId: string;
  scriptIds: readonly string[];
  scripts: ScriptsOf;
  disabled?: boolean;
}) {
  const budget = useBatchBudget(sessionId);
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  return (
    <BudgetMeter usd={total.usd} capUsd={total.capUsd} count={total.over.length}>
      <Summary>
        {scriptIds.some((id) => !lineOf(budget, id)?.exact) ? "Ước tính" : "Giá"} {scriptIds.length}{" "}
        kịch bản chưa gửi làm video, {perVideo(budget)}.
      </Summary>
      <OverLines
        sessionId={sessionId}
        budget={budget}
        over={total.over}
        scripts={scripts}
        disabled={disabled}
      />
    </BudgetMeter>
  );
}

export function StagingBudget({
  sessionId,
  scriptIds,
  scripts,
}: {
  sessionId: string;
  scriptIds: readonly string[];
  scripts: ScriptsOf;
}) {
  const budget = useBatchBudget(sessionId);
  if (!budget || scriptIds.length === 0) return null;
  const total = batchTotal(budget, scriptIds);
  return (
    <BudgetMeter usd={total.usd} capUsd={total.capUsd} count={total.over.length}>
      <Summary>
        Giá {scriptIds.length} video chưa bắt đầu tạo, {perVideo(budget)}.
      </Summary>
      <OverLines sessionId={sessionId} budget={budget} over={total.over} scripts={scripts} />
    </BudgetMeter>
  );
}

export function OverBudgetChoices({
  sessionId,
  scriptId,
  usd,
  fitted,
  stagesAgain = true,
  priceShown = false,
}: {
  sessionId: string;
  scriptId: string;
  usd: number;
  fitted: boolean;
  stagesAgain?: boolean;
  priceShown?: boolean | undefined;
}) {
  const { error, run, busy, bringIntoBudget } = useFit(sessionId);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {(fitted || !priceShown) && (
        <span className="text-destructive-foreground tabular-nums">
          {fitted ? `Vẫn vượt, ${formatCost(usd)}` : formatCost(usd)}
        </span>
      )}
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
  priceShown,
}: {
  sessionId: string;
  scriptId: string;
  line: BatchLine | null;
  priceShown?: boolean | undefined;
}) {
  if (!line?.exact || !line.over || line.kept) return null;
  return (
    <OverBudgetChoices
      sessionId={sessionId}
      scriptId={scriptId}
      usd={line.usd}
      fitted={line.fitted}
      priceShown={priceShown}
    />
  );
}

export function AtCeilingActions({
  ids,
  neededUsd,
  run,
  size = "default",
}: {
  ids: { sessionId: string; scriptId: string };
  neededUsd: number;
  run: (work: () => Promise<unknown>) => void;
  size?: "default" | "xs";
}) {
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="outline"
        size={size}
        onClick={() => run(() => api.invoke("video:stop-at-ceiling", ids))}
      >
        Dừng
      </Button>
      <HoldButton
        tone="outline"
        size={size}
        onHold={() =>
          run(() => api.invoke("video:continue-at-ceiling", { ...ids, shownUsd: neededUsd }))
        }
      >
        Tiếp tục
        <ButtonPrice>{formatCost(neededUsd)}</ButtonPrice>
      </HoldButton>
    </span>
  );
}

function CeilingRow({
  sessionId,
  scriptId,
  neededUsd,
}: {
  sessionId: string;
  scriptId: string;
  neededUsd: number;
}) {
  const { error, run } = useAction();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-destructive-foreground tabular-nums">
        Cần thêm {formatCost(neededUsd)}
      </span>
      <AtCeilingActions ids={{ sessionId, scriptId }} neededUsd={neededUsd} run={run} size="xs" />
      {error && <span className="text-destructive-foreground">{error}</span>}
    </span>
  );
}

function spendingParts(made: {
  spentUsd: number;
  underwayUsd: number;
  toMakeUsd: number;
  counted: number;
}): string[] {
  return [
    made.spentUsd > 0 ? `Đã chi ${formatCost(made.spentUsd)}` : "",
    made.underwayUsd > 0 ? `đang gửi ${formatCost(made.underwayUsd)}` : "",
    made.toMakeUsd > 0
      ? `còn tạo khoảng ${formatCost(made.toMakeUsd)} cho ${made.counted} video`
      : "",
  ].filter(Boolean);
}

function sentenceOf(parts: string[]): string {
  const text = parts.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

export function VideosBudget({
  sessionId,
  scriptIds,
  jobOf,
  scripts,
}: {
  sessionId: string;
  scriptIds: readonly string[];
  jobOf: (scriptId: string) => VideoJob | undefined;
  scripts: ScriptsOf;
}) {
  const budget = useBatchBudget(sessionId);
  if (!budget || scriptIds.length === 0) return null;
  const made = batchSpending(
    scriptIds.map((id) => ({ priceUsd: lineOf(budget, id)?.usd ?? 0, job: jobOf(id) })),
    budget.budgetUsd,
  );
  const waiting = scriptIds.filter((id) => waitsForBudgetChoice(jobOf(id), budget.budgetUsd));
  const atCeiling = scriptIds.filter((id) => jobOf(id)?.atCeiling);
  const restage = waiting.filter((id) => {
    const job = jobOf(id);
    return job ? fitsByStagingAgain(job) : false;
  });
  return (
    <BudgetMeter usd={made.totalUsd} capUsd={made.capUsd} count={waiting.length + atCeiling.length}>
      <Summary>
        {sentenceOf([...spendingParts(made), perVideo(budget)])}
        {made.settled && ` ${made.done} video xong, ${made.inside} trong ngân sách.`}
        {made.madeBeforeBudget > 0 &&
          ` Không tính ${made.madeBeforeBudget} video bắt đầu trước khi có ngân sách.`}
      </Summary>
      <FitAll sessionId={sessionId} scriptIds={restage} />
      {waiting.length + atCeiling.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {atCeiling.map((id) => (
            <OverRow key={id} number={scripts.numberOf(id)} script={scripts.scriptOf(id)}>
              <CeilingRow
                sessionId={sessionId}
                scriptId={id}
                neededUsd={jobOf(id)?.atCeiling?.neededUsd ?? 0}
              />
            </OverRow>
          ))}
          {waiting.map((id) => {
            const job = jobOf(id);
            if (!job) return null;
            return (
              <OverRow key={id} number={scripts.numberOf(id)} script={scripts.scriptOf(id)}>
                <OverBudgetChoices
                  sessionId={sessionId}
                  scriptId={id}
                  usd={priceWithSpentUsd(job)}
                  fitted={Boolean(job.fitToBudget)}
                  stagesAgain={fitsByStagingAgain(job)}
                />
              </OverRow>
            );
          })}
        </ul>
      )}
    </BudgetMeter>
  );
}

function FitAll({ sessionId, scriptIds }: { sessionId: string; scriptIds: string[] }) {
  const { error, busy, bringIntoBudget } = useFit(sessionId);
  if (scriptIds.length < 2) return null;
  return (
    <AllAction>
      {error && <span className="text-destructive-foreground">{error}</span>}
      <Button
        variant="outline"
        size="xs"
        disabled={busy}
        onClick={() => bringIntoBudget(scriptIds)}
      >
        {busy && <LoaderCircle className="animate-spin" />}
        Đưa cả {scriptIds.length} về ngân sách
      </Button>
    </AllAction>
  );
}
