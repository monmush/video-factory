import {
  type CostPanel,
  costPanel,
  estimateText,
  type Money,
  moneyText,
  type PanelLine,
} from "@shared/cost/table";
import { pictureRuleText, pictureSumText } from "@shared/models";
import type { VideoJob } from "@shared/video-job";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useClipRates } from "@/lib/video-jobs";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

export const unknownMark = (costs: CostPanel) => (costs.unknownSteps > 0 ? " +?" : "");

export function costHeadline(job: VideoJob, costs: CostPanel): string {
  if (job.status === "idle")
    return `Chi phí dự kiến ${estimateText(costs.estimateUsd)}${unknownMark(costs)}`;
  const paid = moneyText(costs.paid ?? { usd: 0, billed: true });
  if (job.status === "done") return `Chi phí ${paid}`;
  return `Chi phí ${paid}, còn ${estimateText(costs.leftUsd ?? 0)}`;
}

function EstimateCell({ usd }: { usd?: number | null }) {
  if (usd === undefined) return <>—</>;
  if (usd === null) return <>?</>;
  return <span className="text-muted-foreground">{estimateText(usd)}</span>;
}

const PaidCell = ({ paid }: { paid: Money | null }) => <>{paid ? moneyText(paid) : "—"}</>;

function PaidHeader() {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="cursor-default" />}>Đã chi</TooltipTrigger>
      <TooltipPopup side="top" align="center" className="text-xs">
        Số có dấu ~ là ứng dụng tự tính
      </TooltipPopup>
    </Tooltip>
  );
}

function HowCounted({ hover, children }: { hover: string | null; children: ReactNode }) {
  if (!hover) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="cursor-default underline decoration-dotted" />}>
        {children}
      </TooltipTrigger>
      <TooltipPopup side="top" align="end" className="max-w-xs text-xs">
        {hover}
      </TooltipPopup>
    </Tooltip>
  );
}

function Line({
  line,
  redone = false,
  detail,
  hover = null,
  paidColumn,
  className,
}: {
  line: PanelLine;
  redone?: boolean;
  detail: string;
  hover?: string | null;
  paidColumn: boolean;
  className: string;
}) {
  return (
    <tr className="border-b last:border-b-0">
      <td className={`${className} pr-3`}>
        {redone ? (
          <span className="inline-flex gap-1.5">
            <span>{line.label}</span>
            <span>Làm lại</span>
          </span>
        ) : (
          line.label
        )}
      </td>
      <td className={`${className} pr-3 text-right text-muted-foreground`}>{detail}</td>
      <td className={`${className} text-right`}>
        <HowCounted hover={hover}>
          <EstimateCell usd={line.estimateUsd} />
        </HowCounted>
      </td>
      {paidColumn && (
        <td className={`${className} pl-3 text-right`}>
          <PaidCell paid={line.paid} />
        </td>
      )}
    </tr>
  );
}

const countText = (count: number) => (count > 1 ? `×${count}` : "");

export function LivePlanFold({ job, className }: { job: VideoJob; className?: string }) {
  const rates = useClipRates();
  const costs = costPanel(job, rates);
  if (!costs) return null;
  return (
    <details className={cn("text-xs", className ?? "mt-3 ml-7.5 max-w-xl")}>
      <summary className="w-fit cursor-pointer text-muted-foreground tabular-nums hover:text-foreground">
        {costHeadline(job, costs)}
      </summary>
      <CostBreakdown job={job} costs={costs} />
    </details>
  );
}

export function CostBreakdown({ job, costs }: { job: VideoJob; costs: CostPanel }) {
  const paidColumn = costs.paid !== null;
  const notStarted = job.status === "idle";
  const note = [
    notStarted ? "Chưa gồm cảnh phải làm lại" : "",
    costs.unknownSteps > 0 ? `${costs.unknownSteps} bước chưa rõ giá` : "",
  ]
    .filter(Boolean)
    .join(". ");
  const heads = (
    <thead>
      <tr className="text-muted-foreground">
        <th />
        <th />
        <th className="py-1 text-right font-normal">Dự tính</th>
        {paidColumn && (
          <th className="py-1 pl-3 text-right font-normal">
            <PaidHeader />
          </th>
        )}
      </tr>
    </thead>
  );
  return (
    <div className="mt-1.5">
      <table className="w-full tabular-nums">
        {heads}
        <tbody>
          {costs.groups.map((g) => (
            <Line
              key={g.key}
              line={g}
              detail={countText(g.count)}
              hover={g.picture ? pictureRuleText(g.picture) : null}
              paidColumn={paidColumn}
              className="py-1"
            />
          ))}
          {costs.redone && (
            <Line
              line={costs.redone}
              detail={countText(costs.redone.count)}
              paidColumn={paidColumn}
              className="py-1"
            />
          )}
          <tr className="font-medium">
            <td className="py-1 pr-3">Tổng</td>
            <td />
            <td className="py-1 text-right">
              {estimateText(costs.estimateUsd)}
              {unknownMark(costs)}
            </td>
            {paidColumn && (
              <td className="py-1 pl-3 text-right">
                <PaidCell paid={costs.paid} />
              </td>
            )}
          </tr>
        </tbody>
      </table>
      {note && <p className="mt-1.5 text-muted-foreground">{note}</p>}
      <details className="mt-1.5">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Từng bước
        </summary>
        <table className="mt-1 w-full tabular-nums">
          {heads}
          <tbody>
            {costs.steps.map((step) => (
              <Line
                key={step.key}
                line={step}
                detail={step.quantity}
                hover={step.picture ? pictureSumText(step.picture) : null}
                paidColumn={paidColumn}
                className="py-0.5"
              />
            ))}
            {costs.redoneSteps.map((step) => (
              <Line
                key={step.key}
                line={step}
                redone
                detail=""
                paidColumn={paidColumn}
                className="py-0.5"
              />
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
