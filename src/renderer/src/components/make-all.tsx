import { boardOrder, inPlay } from "@shared/board";
import { startUnderBudget } from "@shared/cost/budget-start";
import type { ClipRates } from "@shared/cost/clip-rates";
import { batchToMake, holdPriceUsd, unknownPriceSteps } from "@shared/cost/estimate";
import { estimateText } from "@shared/cost/table";
import type { Script } from "@shared/ipc";
import { orderOpen, unsettledIds } from "@shared/make-order";
import { committedIds } from "@shared/ready-check";
import { makeableNow } from "@shared/staging-status";
import { followSeriesModels, type VideoJob } from "@shared/video-job";
import { stagingRows } from "@shared/video-rows";
import { api } from "@/lib/api";
import { useBoard, useStacks } from "@/lib/board";
import { stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { useClipRates, useVideoJobs } from "@/lib/video-jobs";
import { useWorkspace } from "@/lib/workspace";
import { useMakeVideos } from "./ready-check";
import { ButtonPrice, HoldButton } from "./ui/hold-button";

export function sentVideosBatchAlsoFinishes(
  sent: Script[],
  jobs: ReadonlyMap<string, VideoJob>,
): Script[] {
  return sent.filter((s) => {
    const job = jobs.get(s.id);
    if (!job) return true;
    if (job.status === "running" || job.status === "waiting") return job.pause && !job.reviewed;
    return job.status !== "done";
  });
}

export function priceOfThisHold(job: VideoJob, rates: ClipRates): string {
  return `${estimateText(holdPriceUsd(job, rates))}${unknownPriceSteps(job) ? " +?" : ""}`;
}

export function useBatch(sessionId: string) {
  const board = useBoard(sessionId);
  const { sessions, assets } = useWorkspace();
  const session = sessions.find((s) => s.id === sessionId);
  const state = useVideoJobs(sessionId);
  const rates = useClipRates();
  const make = useMakeVideos({ sessionId });
  const places = useSeriesPlaces(sessionId);
  const { stacks, stacked } = useStacks(sessionId);
  if (!board || !session || !state) return null;
  const order = boardOrder(board.scripts);
  const rows = stagingRows(board.scripts, stacks, stacked);
  const committed = committedIds(session, board.scripts);
  const finished = inPlay(board.scripts);
  const sent = finished.filter((s) => committed.includes(s.id));
  const jobOf = (scriptId: string) => {
    const job = state.jobs.get(scriptId);
    return job && followSeriesModels(job, make.models);
  };
  const staged = (s: Script) => makeableNow(jobOf(s.id), s, places, assets);
  const stagingOfScript = (s: Script) => stagingOf(jobOf(s.id), s, places);
  const sum = (list: Script[]) =>
    batchToMake(
      list.map((s) => jobOf(s.id)),
      rates,
    ).usd;
  const stalled = sentVideosBatchAlsoFinishes(sent, state.jobs);
  return {
    session,
    order,
    rows,
    committed,
    finished,
    sent,
    stalled,
    jobOf,
    staged,
    stagingOfScript,
    sum,
    make,
    rates,
  };
}

export type Batch = NonNullable<ReturnType<typeof useBatch>>;

export function MakeAll({ sessionId, batch }: { sessionId: string; batch: Batch }) {
  const all = useAction();
  const { staged: isStaged, sum, session } = batch;
  const ordered = orderOpen(session.order) ? unsettledIds(session.order) : [];
  const stalled = batch.stalled.filter((s) => !ordered.includes(s.id));
  const staged = stalled.filter(isStaged);
  const waits = (s: Script) => {
    const job = batch.jobOf(s.id);
    return Boolean(
      job &&
        (job.atCeiling || startUnderBudget(job, batch.make.budgetUsd, batch.rates).kind !== "go"),
    );
  };
  const ready = staged.filter((s) => !waits(s));
  if (stalled.length <= 1 || ready.length === 0) return null;
  const holdAll = () => all.run(() => api.invoke("video:make-all", { sessionId, scriptIds: [] }));
  return (
    <>
      {all.error && <span className="text-xs text-destructive-foreground">{all.error}</span>}
      <HoldButton onHold={holdAll}>
        Giữ để tạo hết {ready.length} video
        <ButtonPrice>{estimateText(sum(ready))}</ButtonPrice>
      </HoldButton>
    </>
  );
}
