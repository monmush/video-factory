import type { BatchLine } from "@shared/cost/budget-batch";
import type { ClipRates } from "@shared/cost/clip-rates";
import { costToFinishUsd } from "@shared/cost/estimate";
import { costPanel, estimateText } from "@shared/cost/table";
import { formatCost } from "@shared/credits";
import type { VideoJob } from "@shared/video-job";
import { cn } from "@/lib/utils";
import { useClipRates } from "@/lib/video-jobs";
import { overBudgetOnCard } from "./budget-bar";
import { CostBreakdown, costHeadline, unknownMark } from "./live-plan";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";

export function priceText(job: VideoJob, rates: ClipRates): string | null {
  const costs = costPanel(job, rates);
  if (costs) {
    return job.status === "idle"
      ? `${estimateText(costs.estimateUsd)}${unknownMark(costs)}`
      : costHeadline(job, costs);
  }
  const usd = costToFinishUsd(job, rates);
  return usd === null ? null : estimateText(usd);
}

export function StagingPrice({
  job,
  line,
  budgetUsd,
  className,
}: {
  job: VideoJob;
  line: BatchLine | null;
  budgetUsd: number | null;
  className?: string;
}) {
  const rates = useClipRates();
  const text = priceText(job, rates);
  if (!text) return null;
  const costs = costPanel(job, rates);
  const over = overBudgetOnCard(line);
  const shown = (
    <>
      <span className={cn("font-medium", over && "text-destructive-foreground")}>{text}</span>
      {budgetUsd !== null && job.status === "idle" && (
        <span className="text-xs text-muted-foreground"> / {formatCost(budgetUsd)}</span>
      )}
    </>
  );
  const look = cn("w-fit whitespace-nowrap tabular-nums", className);
  if (!costs) return <span className={look}>{shown}</span>;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Chi phí ${text}`}
            className={cn(
              look,
              "-mx-1.5 cursor-pointer rounded-md px-1.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent",
            )}
          />
        }
      >
        {shown}
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start" className="w-[24rem] text-xs">
        <CostBreakdown job={job} costs={costs} />
      </PopoverPopup>
    </Popover>
  );
}
