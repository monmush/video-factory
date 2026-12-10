import { formatClock, formatSeconds } from "@shared/board";
import { kindsMade } from "@shared/cost/before-staging";
import { swapsTheVoice } from "@shared/cost/swap-cost";
import { formatCost } from "@shared/credits";
import { MODELS_KEPT, modelsOpen } from "@shared/edit-in-place";
import {
  MODEL_KIND_ORDER,
  type ModelKind,
  modelsLabel,
  resolvedModels,
  type SeriesModels,
} from "@shared/models";
import { isNetworkMessage } from "@shared/net-error";
import { phaseSecNow, timed, totalSec } from "@shared/phase-clock";
import { subtitlesBeingMade } from "@shared/recut";
import { OUTDATED_TEXT } from "@shared/staging-status";
import { usedModels } from "@shared/used-models";
import {
  doneShots,
  isGenerated,
  jobPhase,
  modelsOf,
  remainingSec,
  type StepAverages,
  type TimedPhase,
  type VideoJob,
  waitLine,
} from "@shared/video-job";
import { SWAP_LABEL } from "@shared/voice-swap";
import { Check, Clock } from "lucide-react";
import type { ScriptStaging } from "@/lib/staging";
import { cn } from "@/lib/utils";
import { useNow } from "@/lib/video-jobs";
import { type Fact, Facts } from "../facts";
import { MODELS_LABEL, ModelsMenu } from "../models-chip";
import { InlineMenuTrigger } from "../tempo-menu";
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function ModelsRow({
  job,
  series,
  onPick,
}: {
  job: VideoJob | null;
  series: SeriesModels | undefined;
  onPick: (kind: ModelKind, id: string | null) => void;
}) {
  const followed = resolvedModels(series);
  const label = modelsLabel(job ? modelsOf(job) : followed);
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-muted-foreground">{MODELS_LABEL}</span>
      {!job || modelsOpen(job) ? (
        <ModelsMenu
          trigger={<InlineMenuTrigger label={`${MODELS_LABEL}: ${label}`} value={label} />}
          value={job?.ownModels}
          onPick={onPick}
          onClear={() => {
            for (const kind of MODEL_KIND_ORDER) if (job?.ownModels?.[kind]) onPick(kind, null);
          }}
          followLabel="Theo series"
          clearLabel="Theo series"
          followed={followed}
          kinds={kindsMade(!job?.speechReadOnly)}
        />
      ) : (
        <Menu>
          <InlineMenuTrigger label={`${MODELS_LABEL}: ${label}`} value={label} />
          <MenuPopup align="start" className="min-w-56">
            {usedModels(job).map((used) => (
              <MenuGroup key={used.kind}>
                <MenuGroupLabel>{used.label}</MenuGroupLabel>
                {used.names.map((name) => (
                  <div key={name} className="px-2.5 pb-1.5 text-sm">
                    {name}
                  </div>
                ))}
              </MenuGroup>
            ))}
            {job.modelsKept && (
              <p className="max-w-64 border-t px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
                {MODELS_KEPT}
              </p>
            )}
          </MenuPopup>
        </Menu>
      )}
    </span>
  );
}

export const hasPlanTable = (job: VideoJob) => Boolean(job.live);

const minutes = (seconds: number) => `còn ~${Math.max(1, Math.round(seconds / 60))} phút`;

function stagingLine({ status, reasons }: ScriptStaging): string | null {
  if (status === "staging") return "Đang dàn dựng";
  if (status === "failed") return "Lỗi dàn dựng";
  if (status === "outdated" && reasons[0]) return OUTDATED_TEXT[reasons[0]];
  return null;
}

function statusLine(
  job: VideoJob | null,
  seconds: number,
  staging: ScriptStaging,
  averages: StepAverages,
  now: number,
): Fact[] {
  const stagingNow = stagingLine(staging);
  if (stagingNow) return [stagingNow];
  const length = formatSeconds(seconds);
  if (staging.canStage && staging.status === "none") {
    return ["Chưa dàn dựng", length];
  }
  if (!job || job.status === "idle") return [length];
  if (job.offline && (job.status === "running" || job.status === "waiting"))
    return [waitLine(job.offline)];
  const done = doneShots(job);
  const total = job.shots.length;
  switch (job.status) {
    case "waiting":
      return ["Chờ đến lượt"];
    case "done":
      return [job.recutError];
    case "review":
      return ["Xem cảnh chính"];
    case "stopped":
      if (job.atCeiling) return [`Cần thêm ${formatCost(job.atCeiling.neededUsd)} để xong`];
      return ["Đã dừng", `${done}/${total} cảnh`];
    case "failed": {
      const failed =
        job.shots.filter((s) => s.state === "failed").length +
        (job.segments ?? []).filter((s) => s.state === "failed").length;
      if (failed) return [`Lỗi ${failed} cảnh`, `${done}/${total} cảnh`];
      return [isNetworkMessage(job.error) ? "Mất kết nối" : `Lỗi: ${job.error ?? ""}`];
    }
  }
  const elapsed = timed(job) ? formatClock(totalSec(phaseSecNow(job, now))) : null;
  const left = minutes(remainingSec(job, averages, now));
  const phase = jobPhase(job);
  if (phase === "plan") return [PLAN_LABEL, elapsed, left];
  if (phase === "assemble" || phase === "done") return [elapsed];
  return [elapsed, left];
}

type Stage = {
  label: string;
  state: "done" | "now" | "next";
  count?: string;
  busy?: string;
  phases: readonly TimedPhase[];
};

const PLAN_LABEL = "Lên cảnh quay";

const ORDER: readonly string[] = ["frames", "speech", "shots", "assemble"];

const assembleLabel = (subtitles: boolean) => (subtitles ? "Ghép video và phụ đề" : "Ghép video");

export const recutting = (job: VideoJob) => Boolean(job.recut && job.status === "done");

function stages(job: VideoJob, subtitles: boolean): Stage[] {
  const phase = recutting(job) ? "assemble" : jobPhase(job);
  const at = ORDER.indexOf(phase === "voice" ? "speech" : phase);
  const state = (name: string): Stage["state"] => {
    const i = ORDER.indexOf(name);
    return phase === "done" || i < at ? "done" : i === at ? "now" : "next";
  };
  const stills = job.frames.filter((f) => isGenerated(job) || f.kind === "product");
  const made = stills.filter((f) => f.file).length;
  const shots = job.shots.filter((s) => s.state === "done").length;
  const rendering = job.shots.filter((s) => s.state === "rendering").length;
  const segments = job.segments ?? [];
  const spoken = segments.filter((s) => s.state === "done").length;
  const speaking = segments.filter((s) => s.state === "rendering").length;
  const voice: Stage = {
    label: "Tạo lời nói",
    state: state("speech"),
    phases: ["speech", "voice"],
    count: `${spoken}/${segments.length}`,
    ...(speaking && state("speech") === "now" ? { busy: `${speaking} đang tạo` } : {}),
  };
  const swapped = voiceSwapStage(job, voice.state);
  const frames: Stage = {
    label: "Vẽ khung hình",
    state: state("frames"),
    phases: ["frames"],
    ...(stills.length ? { count: `${made}/${stills.length}` } : {}),
  };
  const voices = characterVoicesStage(job);
  const list: Stage[] = [
    frames,
    ...voices,
    voice,
    ...swapped,
    {
      label: "Quay cảnh",
      state: state("shots"),
      phases: ["shots"],
      count: `${shots}/${job.shots.length}`,
      ...(rendering && state("shots") === "now" ? { busy: `${rendering} đang quay` } : {}),
    },
    {
      label: assembleLabel(subtitlesBeingMade(job, subtitles)),
      state: state("assemble"),
      phases: ["assemble"],
      ...(job.assembleProgress !== undefined && state("assemble") === "now"
        ? { count: `${Math.round(job.assembleProgress * 100)}%` }
        : {}),
    },
  ];
  return stopsAfterStills(job) ? list.slice(0, 1 + voices.length) : list;
}

function voiceSwapStage(job: VideoJob, speech: Stage["state"]): Stage[] {
  const swaps = (job.segments ?? []).filter((s) => swapsTheVoice(job, s));
  if (!swaps.length) return [];
  const done = swaps.filter((s) => s.swap?.state === "done").length;
  const making = swaps.filter((s) => s.swap?.state === "rendering").length;
  return [
    {
      label: SWAP_LABEL,
      state: done === swaps.length ? "done" : speech,
      phases: [],
      count: `${done}/${swaps.length}`,
      ...(making ? { busy: `${making} đang tạo` } : {}),
    },
  ];
}

function characterVoicesStage(job: VideoJob): Stage[] {
  const made = (job.voices ?? []).filter((v) => v.toMake);
  if (!made.length) return [];
  const ready = made.filter((v) => v.ready).length;
  const making = job.status === "running" || made.some((v) => v.requestId && !v.ready && !v.error);
  return [
    {
      label: "Tạo giọng nhân vật",
      state: ready === made.length ? "done" : making ? "now" : "next",
      phases: [],
      count: `${ready}/${made.length}`,
    },
  ];
}

const stopsAfterStills = (job: VideoJob) =>
  Boolean(
    job.pause &&
      !job.reviewed &&
      job.shots.every((s) => s.state === "queued" || s.state === "planned"),
  );

function stageSec(spent: Partial<Record<TimedPhase, number>>, stage: Stage): number | null {
  const recorded = stage.phases.filter((p) => spent[p] !== undefined);
  return recorded.length ? recorded.reduce((n, p) => n + (spent[p] ?? 0), 0) : null;
}

export function StatusFacts({
  job,
  seconds,
  staging,
  averages,
  className,
}: {
  job: VideoJob | null;
  seconds: number;
  staging: ScriptStaging;
  averages: StepAverages;
  className: string;
}) {
  const now = useNow(job?.status === "running");
  return <Facts parts={statusLine(job, seconds, staging, averages, now)} className={className} />;
}

export function MakingSteps({ job, subtitles }: { job: VideoJob; subtitles: boolean }) {
  const now = useNow(job.status === "running");
  const spent = phaseSecNow(job, now);
  return (
    <ol className="mt-2 ml-7.5 flex flex-col gap-1 border-l border-border pl-3 text-xs tabular-nums">
      {stages(job, subtitles).map((stage) => (
        <li
          key={stage.label}
          className={cn(
            "flex items-center gap-1.5",
            stage.state === "done" && "text-muted-foreground/70",
            stage.state === "next" && "text-muted-foreground/40",
          )}
        >
          {stage.state === "done" ? (
            <Check className="size-3" aria-hidden />
          ) : (
            <span className="size-3" aria-hidden />
          )}
          {stage.state === "now" ? (
            <span className="shimmer-text">{stage.label}</span>
          ) : (
            <span>{stage.label}</span>
          )}
          {stage.count && <span className="text-muted-foreground">{stage.count}</span>}
          {stage.busy && <span className="text-muted-foreground">{stage.busy}</span>}
          {stage.state !== "next" && stageSec(spent, stage) !== null && (
            <span className="text-muted-foreground">
              {formatClock(stageSec(spent, stage) ?? 0)}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

export function MakingTime({ job, subtitles }: { job: VideoJob; subtitles: boolean }) {
  const spent = job.phaseSec;
  if (!spent) return null;
  const total = totalSec(spent);
  if (!(total > 0)) return null;
  const rows = [
    { label: PLAN_LABEL, sec: spent.plan },
    ...stages({ ...job, pause: false }, subtitles).map((stage) => ({
      label: stage.label,
      sec: stageSec(spent, stage) ?? undefined,
    })),
  ].filter((row) => row.sec !== undefined);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="flex cursor-default items-center gap-1 text-muted-foreground tabular-nums" />
        }
      >
        <Clock className="size-3" aria-hidden />
        {formatClock(total)}
      </TooltipTrigger>
      <TooltipPopup side="top" align="start" className="text-xs tabular-nums">
        <div className="flex flex-col gap-0.5">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-4">
              <span>{row.label}</span>
              <span>{formatClock(row.sec ?? 0)}</span>
            </div>
          ))}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
