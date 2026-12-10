import { formatSeconds, scriptNumber } from "@shared/board";
import type { BatchBudget } from "@shared/cost/budget-batch";
import type { Script } from "@shared/ipc";
import { NO_PLACE } from "@shared/series-place";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { reloadBoard, useBoardError, useStacks } from "@/lib/board";
import { useHasPlace } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { refreshWorkspace } from "@/lib/workspace";
import { AssetPicker } from "./asset-picker";
import { BoardToast } from "./board-notice";
import { StagingBudget, scriptsOf, useBatchBudget } from "./budget-bar";
import { LoadError } from "./load-error";
import { type Batch, useBatch } from "./make-all";
import { ReadyCheckDialog, useSeriesPlaceIds } from "./ready-check";
import { StackToggle } from "./stack-toggle";
import { CardMenu, MADE, planningWork, useCard, Versions } from "./staging-card";
import { StagingFocus } from "./staging-focus";
import { Button } from "./ui/button";
import {
  NUMBER_CELL,
  placeIn,
  RowState,
  returnToRow,
  STATE_SPAN,
  type VideoColumn,
  VideoRow,
  VideoTable,
  WIDE_CELL,
} from "./video-table";

function onStagingStep(batch: Batch) {
  const rows = batch.rows;
  const made = (s: Script) => batch.stagingOfScript(s).status === "started";
  const unstarted = rows.filter((s) => !made(s));
  const toStage = unstarted.filter((s) => batch.stagingOfScript(s).canStage);
  const toCommit = unstarted.filter(
    (s) => batch.stagingOfScript(s).status === "ready" && !batch.committed.includes(s.id),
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
    show: (scriptId: string) =>
      void navigate({
        to: "/sessions/$sessionId/staging",
        params: { sessionId },
        search: { video: scriptId },
        replace: true,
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
  const boardError = useBoardError(sessionId);
  const placeReady = useHasPlace(sessionId);
  const budget = useBatchBudget(sessionId);
  const route = useVideoRoute(sessionId);
  const focused = batch && route.video ? batch.order.find((s) => s.id === route.video) : undefined;
  useReturnFocus(Boolean(batch) && !focused);
  if (!batch) {
    return boardError ? (
      <LoadError error={boardError} onRetry={() => reloadBoard(sessionId)} />
    ) : null;
  }

  if (focused) {
    return (
      <StagingFocus
        key={focused.id}
        sessionId={sessionId}
        script={focused}
        number={scriptNumber(focused)}
        batch={batch}
        budget={budget}
        placeReady={placeReady}
        scene={route.scene}
        onScene={route.showScene}
        place={placeIn(onStagingStep(batch).rows, focused.id, route.show, route.back)}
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
      <VideoTable label="Video" grid={ROW_GRID} columns={COLUMNS}>
        {rows.map((script) =>
          made(script) ? (
            <MadeRow key={script.id} {...shared} script={script} number={scriptNumber(script)} />
          ) : (
            <StagingRow key={script.id} {...shared} script={script} number={scriptNumber(script)} />
          ),
        )}
      </VideoTable>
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

function SeeVideo({ sessionId, scriptId }: { sessionId: string; scriptId: string }) {
  return (
    <Button
      variant="ghost-muted"
      size="sm"
      render={
        <Link
          to="/sessions/$sessionId/videos"
          params={{ sessionId }}
          search={{ video: scriptId }}
        />
      }
    >
      Xem video
      <ArrowRight />
    </Button>
  );
}

const DETAIL_WHEN_WIDE = "hidden @3xl:inline";

const ROW_GRID =
  "grid-cols-[2.75rem_minmax(8rem,1fr)_10.5rem_2.5rem] @3xl:grid-cols-[2.75rem_minmax(8rem,1fr)_9rem_3rem_7rem_2.5rem]";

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
    <VideoRow
      script={script}
      number={number}
      onOpen={open}
      quiet
      marks={<Versions sessionId={sessionId} script={script} batch={batch} />}
    >
      <RowState
        className={STATE_SPAN}
        action={<SeeVideo sessionId={sessionId} scriptId={script.id} />}
      >
        <span className="hidden text-xs text-muted-foreground @3xl:inline">{MADE}</span>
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
      marks={<Versions sessionId={sessionId} script={script} batch={batch} />}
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
          {card.statusParts.filter(Boolean).map((part, at) => (
            <span key={String(part)} className={cn("mr-2", at > 0 && DETAIL_WHEN_WIDE)}>
              {part}
            </span>
          ))}
          {job?.planning && <span className={DETAIL_WHEN_WIDE}>{job.planningSteps?.at(-1)}</span>}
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
  const focused = Boolean(useSearch({ from: "/sessions/$sessionId/staging" }).video);
  const { stacked, canStack } = useStacks(sessionId);
  const { error, run } = useAction();
  if (!batch) return null;
  const { unstarted, toStage, toCommit } = onStagingStep(batch);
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
      {canStack && !focused && <StackToggle on={stacked} />}
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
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
