import { beingShortened, formatSeconds, scriptNumber } from "@shared/board";
import type { BatchBudget } from "@shared/cost/budget-batch";
import type { Script } from "@shared/ipc";
import { NO_PLACE } from "@shared/series-place";
import { stageable } from "@shared/staging-status";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSessionLayout } from "@/lib/board";
import { useHasPlace } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { refreshWorkspace } from "@/lib/workspace";
import { AssetPicker } from "./asset-picker";
import { BoardToast } from "./board-notice";
import { StagingBudget, scriptsOf, useBatchBudget } from "./budget-bar";
import { LayoutToggle } from "./layout-toggle";
import { type Batch, useBatch } from "./make-all";
import { ReadyCheckDialog, useSeriesPlaceIds } from "./ready-check";
import { PlanningSteps } from "./shot-brief";
import { CardMenu, planningWork, Title, useCard } from "./staging-card";
import { StagingFocus } from "./staging-focus";
import { Button } from "./ui/button";
import {
  NUMBER_CELL,
  RowState,
  returnToRow,
  STATE_SPAN,
  VIDEO_CARDS,
  type VideoColumn,
  VideoRow,
  VideoTable,
  WIDE_CELL,
} from "./video-table";

function onStagingStep(batch: Batch) {
  const rows = batch.finished.filter(
    (s) => (stageable(s) || beingShortened(s)) && !batch.leftOut(s),
  );
  const made = (s: Script) => batch.stagingOfScript(s).status === "started";
  const unstarted = rows.filter((s) => !made(s));
  const toStage = unstarted.filter((s) => batch.stagingOfScript(s).canStage);
  const toCommit = unstarted.filter(
    (s) =>
      batch.stagingOfScript(s).status === "ready" &&
      !batch.committed.includes(s.id) &&
      !batch.underStack(s),
  );
  return { rows, made, unstarted, toStage, toCommit };
}

function useCommitToVideos(sessionId: string) {
  const navigate = useNavigate();
  return async (ids: string[]) => {
    await api.invoke("session:approve", sessionId, ids);
    await navigate({ to: "/sessions/$sessionId/videos", params: { sessionId } });
  };
}

let returnTo: string | null = null;

function useVideoRoute(sessionId: string) {
  const navigate = useNavigate();
  const search = useSearch({ from: "/sessions/$sessionId/staging" });
  return {
    video: search.video ?? null,
    scene: search.scene ?? null,
    open: (scriptId: string) =>
      void navigate({
        to: "/sessions/$sessionId/staging",
        params: { sessionId },
        search: { video: scriptId },
      }),
    back: () => {
      returnTo = search.video ?? null;
      void navigate({ to: "/sessions/$sessionId/staging", params: { sessionId }, search: {} });
    },
    showScene: (scene: number) =>
      void navigate({
        to: "/sessions/$sessionId/staging",
        params: { sessionId },
        search: { ...(search.video ? { video: search.video } : {}), scene },
        replace: true,
      }),
  };
}

function useReturnFocus(ready: boolean) {
  useEffect(() => {
    if (!ready || !returnTo) return;
    returnToRow(returnTo);
    returnTo = null;
  }, [ready]);
}

export function StagingList({ sessionId }: { sessionId: string }) {
  const batch = useBatch(sessionId);
  const placeReady = useHasPlace(sessionId);
  const budget = useBatchBudget(sessionId);
  const layout = useSessionLayout(sessionId);
  const route = useVideoRoute(sessionId);
  const focused = batch && route.video ? batch.order.find((s) => s.id === route.video) : undefined;
  useReturnFocus(Boolean(batch) && !focused);
  if (!batch) return null;
  const number = scriptNumber;

  if (focused) {
    return (
      <StagingFocus
        key={focused.id}
        sessionId={sessionId}
        script={focused}
        number={number(focused)}
        batch={batch}
        budget={budget}
        placeReady={placeReady}
        scene={route.scene}
        onScene={route.showScene}
        onBack={route.back}
      />
    );
  }

  const { rows, made, unstarted } = onStagingStep(batch);
  const shared = { sessionId, batch, budget, placeReady, onOpen: route.open };

  if (rows.length === 0) {
    return (
      <section className="px-6 pt-4 pb-8">
        <p className="text-muted-foreground">Chưa có kịch bản.</p>
      </section>
    );
  }

  return (
    <section aria-label="Dàn dựng" className="px-6 pt-2 pb-8">
      {!placeReady && unstarted.length > 0 && (
        <p className="mb-3 text-muted-foreground">{NO_PLACE}</p>
      )}
      {layout === "gallery" ? (
        <ul className={VIDEO_CARDS}>
          {rows.map((script) =>
            made(script) ? (
              <MadeCard key={script.id} {...shared} script={script} number={number(script)} />
            ) : (
              <StagingCard key={script.id} {...shared} script={script} number={number(script)} />
            ),
          )}
        </ul>
      ) : (
        <VideoTable label="Video" grid={ROW_GRID} columns={COLUMNS}>
          {rows.map((script) =>
            made(script) ? (
              <MadeRow key={script.id} {...shared} script={script} number={number(script)} />
            ) : (
              <StagingRow key={script.id} {...shared} script={script} number={number(script)} />
            ),
          )}
        </VideoTable>
      )}
      <BoardToast sessionId={sessionId} />
    </section>
  );
}

interface Shared {
  sessionId: string;
  batch: Batch;
  budget: BatchBudget | null;
  placeReady: boolean;
  onOpen: (scriptId: string) => void;
}

const MADE = "Đã tạo video";

function SeeVideo({ sessionId, size }: { sessionId: string; size: "xs" | "sm" }) {
  return (
    <Button
      variant="ghost-muted"
      size={size}
      render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
    >
      Xem video
      <ArrowRight />
    </Button>
  );
}

function MadeCard({
  sessionId,
  script,
  number,
  batch,
  onOpen,
}: Shared & { script: Script; number: number }) {
  const open = batch.jobOf(script.id)?.plan ? () => onOpen(script.id) : undefined;
  return (
    <li className="flex flex-col rounded-xl border bg-card p-4">
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-video-open={script.id}
          disabled={!open}
          onClick={open}
          className="-mx-1 -my-0.5 flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 rounded-md px-1 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        >
          <Title script={script} number={number} quiet />
        </button>
        <CardMenu sessionId={sessionId} script={script} canRestage={false} onRestage={() => {}} />
      </div>
      <p className="mt-1 flex min-h-7 items-center text-xs text-muted-foreground">{MADE}</p>
      <span className="-mr-2 -mb-1 mt-auto self-end pt-2">
        <SeeVideo sessionId={sessionId} size="xs" />
      </span>
    </li>
  );
}

function StagingCard({
  sessionId,
  script,
  number,
  batch,
  budget,
  placeReady,
  onOpen,
}: Shared & { script: Script; number: number }) {
  const card = useCard(sessionId, script, batch, budget, placeReady);
  const { job, staging, ready, viewable } = card;
  const open = viewable ? () => onOpen(script.id) : undefined;
  const scenes = viewable?.shots.length ?? 0;
  return (
    <li
      className="flex flex-col rounded-xl border bg-card p-4"
      {...planningWork(script, staging, job)}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          data-video-open={script.id}
          disabled={!open}
          onClick={open}
          className="-mx-1 -my-0.5 flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 rounded-md px-1 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        >
          <Title script={script} number={number} />
        </button>
        <CardMenu
          sessionId={sessionId}
          script={script}
          canRestage={placeReady && staging.status === "ready"}
          onRestage={() => card.stage(true)}
        />
      </div>
      {ready ? (
        <>
          <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {card.price}
            <span className="text-muted-foreground tabular-nums">
              {formatSeconds(card.seconds)}
            </span>
          </div>
          {card.attention && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {card.attention}
            </div>
          )}
          {open && (
            <Button
              variant="ghost-muted"
              size="xs"
              className="-mr-2 -mb-1 mt-auto self-end pt-2"
              onClick={open}
            >
              Xem {scenes} cảnh
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
            {card.status}
            <span className="ml-auto flex items-center gap-2.5 text-sm">{card.action}</span>
          </div>
          {job?.planning && (
            <PlanningSteps
              className="mt-2 min-h-[4.75rem]"
              steps={job.planningSteps?.length ? job.planningSteps : ["Đọc kịch bản"]}
            />
          )}
          {open && (
            <Button
              variant="ghost-muted"
              size="xs"
              className="-ml-2 mt-2 self-start"
              onClick={open}
            >
              Xem {scenes} cảnh
            </Button>
          )}
        </>
      )}
      {card.error && <p className="mt-2 text-xs text-destructive-foreground">{card.error}</p>}
    </li>
  );
}

const ROW_GRID =
  "grid-cols-[2.25rem_minmax(8rem,1fr)_9rem_1.75rem] @3xl:grid-cols-[2.25rem_minmax(8rem,1fr)_9rem_3rem_7rem_1.75rem]";

const COLUMNS: VideoColumn[] = [
  { key: "price", label: "Giá" },
  { key: "scenes", label: "Cảnh", className: cn(WIDE_CELL, NUMBER_CELL) },
  { key: "length", label: "Độ dài", className: cn(WIDE_CELL, NUMBER_CELL) },
];

function MadeRow({
  sessionId,
  script,
  number,
  batch,
  onOpen,
}: Shared & { script: Script; number: number }) {
  const open = batch.jobOf(script.id)?.plan ? () => onOpen(script.id) : undefined;
  return (
    <VideoRow script={script} number={number} onOpen={open} quiet>
      <RowState className={STATE_SPAN} action={<SeeVideo sessionId={sessionId} size="sm" />}>
        <span className="text-xs text-muted-foreground">{MADE}</span>
      </RowState>
      <span className="flex items-center justify-end">
        <CardMenu sessionId={sessionId} script={script} canRestage={false} onRestage={() => {}} />
      </span>
    </VideoRow>
  );
}

function StagingRow({
  sessionId,
  script,
  number,
  batch,
  budget,
  placeReady,
  onOpen,
}: Shared & { script: Script; number: number }) {
  const card = useCard(sessionId, script, batch, budget, placeReady);
  const { job, staging, ready, viewable } = card;
  const open = viewable ? () => onOpen(script.id) : undefined;
  return (
    <VideoRow
      script={script}
      number={number}
      onOpen={open}
      {...planningWork(script, staging, job)}
      below={
        (card.attention || card.error) && (
          <>
            {card.attention}
            {card.error && <span className="text-destructive-foreground">{card.error}</span>}
          </>
        )
      }
    >
      {ready ? (
        <>
          <span className="tabular-nums">{card.price}</span>
          <span className={cn(WIDE_CELL, NUMBER_CELL)}>{ready.shots.length}</span>
          <span className={cn(WIDE_CELL, NUMBER_CELL, "text-muted-foreground")}>
            {formatSeconds(card.seconds)}
          </span>
        </>
      ) : (
        <RowState
          className={cn(
            STATE_SPAN,
            "text-xs text-muted-foreground tabular-nums",
            card.statusFailed && "text-destructive-foreground",
          )}
          action={card.action}
        >
          {card.statusParts.filter(Boolean).map((part) => (
            <span key={String(part)} className="mr-2">
              {part}
            </span>
          ))}
          {job?.planning && job.planningSteps?.at(-1)}
        </RowState>
      )}
      <span className="flex items-center justify-end">
        <CardMenu
          sessionId={sessionId}
          script={script}
          canRestage={placeReady && staging.status === "ready"}
          onRestage={() => card.stage(true)}
        />
      </span>
    </VideoRow>
  );
}

export function StagingToolbar({ sessionId }: { sessionId: string }) {
  const batch = useBatch(sessionId);
  const commit = useCommitToVideos(sessionId);
  const placeReady = useHasPlace(sessionId);
  const placeIds = useSeriesPlaceIds(sessionId);
  const [pickingPlace, setPickingPlace] = useState(false);
  const layout = useSessionLayout(sessionId);
  const focused = Boolean(useSearch({ from: "/sessions/$sessionId/staging" }).video);
  const { error, run } = useAction();
  if (!batch) return null;
  const { rows, unstarted, toStage, toCommit } = onStagingStep(batch);
  const staging = unstarted.filter((s) => batch.stagingOfScript(s).status === "staging").length;
  const allOutdated = toStage.every((s) => batch.stagingOfScript(s).status === "outdated");
  const stageAll = () =>
    run(() => api.invoke("video:stage", { sessionId, scriptIds: toStage.map((s) => s.id) }));
  const commitIds = placeReady ? toCommit.map((s) => s.id) : [];
  const addPlaces = (environmentIds: string[]) =>
    run(async () => {
      await api.invoke("series:update", { id: batch.session.seriesId, environmentIds });
      await refreshWorkspace();
    });
  const makeVideos = () =>
    batch.make.needsCheck(commitIds) ? batch.make.open(commitIds) : run(() => commit(commitIds));

  return (
    <div className="flex flex-wrap items-center justify-end gap-2.5">
      {rows.length > 0 && !focused && <LayoutToggle sessionId={sessionId} layout={layout} />}
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      {staging > 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">{staging} đang dàn dựng</span>
      )}
      <StagingBudget
        sessionId={sessionId}
        scriptIds={unstarted.map((s) => s.id)}
        scripts={scriptsOf(batch.order)}
      />
      {!placeReady && unstarted.length > 0 && (
        <Button onClick={() => setPickingPlace(true)}>Thêm bối cảnh</Button>
      )}
      {placeReady && toStage.length > 0 && (
        <Button onClick={stageAll}>
          {allOutdated
            ? `Cập nhật ${toStage.length} dàn dựng`
            : `Dàn dựng ${toStage.length} kịch bản`}
        </Button>
      )}
      {commitIds.length > 0 ? (
        <Button variant={toStage.length > 0 ? "outline" : "default"} onClick={makeVideos}>
          Tạo {commitIds.length} video
          <ArrowRight />
        </Button>
      ) : (
        batch.committed.length > 0 && (
          <Button
            variant="outline"
            render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
          >
            Xem video
            <ArrowRight />
          </Button>
        )
      )}
      <AssetPicker
        kind="environment"
        open={pickingPlace}
        onOpenChange={setPickingPlace}
        selected={placeIds}
        onConfirm={addPlaces}
      />
      <ReadyCheckDialog
        sessionId={sessionId}
        scope={batch.make.scope ?? []}
        open={batch.make.scope !== null}
        onOpenChange={(next) => {
          if (!next) batch.make.close();
        }}
        onCommit={commit}
      />
    </div>
  );
}
