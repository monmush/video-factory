import { beingShortened, formatSeconds } from "@shared/board";
import type { BatchBudget } from "@shared/cost/budget-batch";
import type { Script } from "@shared/ipc";
import { scriptSeconds } from "@shared/pace";
import { NO_PLACE } from "@shared/series-place";
import { stageable } from "@shared/staging-status";
import { finishedLength } from "@shared/tempo";
import type { VideoJob } from "@shared/video-job";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { layoutFor, usePreferredLayout } from "@/lib/board";
import { useHasPlace } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { refreshWorkspace, useSeriesTargetSec } from "@/lib/workspace";
import { AssetPicker } from "./asset-picker";
import { BoardToast } from "./board-notice";
import { StagingBudget, scriptsOf, useBatchBudget } from "./budget-bar";
import { LayoutToggle } from "./layout-toggle";
import { type Batch, useBatch } from "./make-all";
import { ReadyCheckDialog, useSeriesPlaceIds } from "./ready-check";
import { PlanningSteps } from "./shot-brief";
import { CardMenu, factLines, planningWork, Title, useCard } from "./staging-card";
import { StagingFocus } from "./staging-focus";
import { Button } from "./ui/button";
import { VideoLength } from "./video-length";

function onStagingStep(batch: Batch) {
  const stageableScripts = batch.finished.filter(
    (s) => (stageable(s) || beingShortened(s)) && !batch.leftOut(s),
  );
  const started = stageableScripts.filter((s) => batch.stagingOfScript(s).status === "started");
  const unstarted = stageableScripts.filter((s) => !started.includes(s));
  const toStage = unstarted.filter((s) => batch.stagingOfScript(s).canStage);
  const toCommit = unstarted.filter(
    (s) =>
      batch.stagingOfScript(s).status === "ready" &&
      !batch.committed.includes(s.id) &&
      !batch.underStack(s),
  );
  return { unstarted, started, toStage, toCommit };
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
    const target = document.querySelector<HTMLElement>(
      `[data-staging-open="${CSS.escape(returnTo)}"]`,
    );
    returnTo = null;
    target?.scrollIntoView({ block: "nearest" });
    target?.focus({ preventScroll: true });
  }, [ready]);
}

export function StagingList({ sessionId }: { sessionId: string }) {
  const batch = useBatch(sessionId);
  const placeReady = useHasPlace(sessionId);
  const budget = useBatchBudget(sessionId);
  const preferredLayout = usePreferredLayout();
  const route = useVideoRoute(sessionId);
  const focused = batch && route.video ? batch.order.find((s) => s.id === route.video) : undefined;
  useReturnFocus(Boolean(batch) && !focused);
  if (!batch) return null;
  const number = (s: Script) => batch.order.indexOf(s) + 1;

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

  const { unstarted, started } = onStagingStep(batch);
  const grid = layoutFor(unstarted.length, preferredLayout) === "gallery";
  const shared = { sessionId, batch, budget, placeReady, onOpen: route.open };

  if (unstarted.length === 0) {
    return (
      <section className="px-6 pt-4 pb-8">
        {started.length > 0 ? (
          <div className="flex items-center gap-3">
            <span className="text-muted-foreground">Tất cả đã tạo video</span>
            <Button
              variant="outline"
              render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
            >
              Xem video
              <ArrowRight />
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground">Chưa có kịch bản.</p>
        )}
        {started.length > 0 && (
          <div className="mt-6">
            <StartedList {...shared} started={started} number={number} />
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Dàn dựng"
      className={cn("@container px-6 pt-2 pb-8", !grid && "mx-auto max-w-6xl")}
    >
      {!placeReady && <p className="mb-3 text-muted-foreground">{NO_PLACE}</p>}
      {grid ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] items-start gap-4">
          {unstarted.map((script) => (
            <StagingCard key={script.id} {...shared} script={script} number={number(script)} />
          ))}
        </ul>
      ) : (
        <StagingRows {...shared} scripts={unstarted} number={number} />
      )}
      {started.length > 0 && (
        <section className="mt-8">
          <h3 className="mb-3 text-sm text-muted-foreground">Đã tạo video</h3>
          <StartedList {...shared} started={started} number={number} />
        </section>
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

function StartedList({
  sessionId,
  started,
  batch,
  number,
  onOpen,
}: Shared & { started: Script[]; number: (script: Script) => number }) {
  return (
    <ul className="flex flex-col gap-2">
      {started.map((script) => (
        <StartedRow
          key={script.id}
          sessionId={sessionId}
          script={script}
          number={number(script)}
          job={batch.jobOf(script.id)}
          onOpen={() => onOpen(script.id)}
        />
      ))}
    </ul>
  );
}

function StartedRow({
  sessionId,
  script,
  number,
  job,
  onOpen,
}: {
  sessionId: string;
  script: Script;
  number: number;
  job: VideoJob | undefined;
  onOpen: () => void;
}) {
  const seriesTargetSec = useSeriesTargetSec(sessionId);
  const finished = job?.status === "done" && job.final ? finishedLength(job) : null;
  return (
    <li className="flex min-h-11 items-center gap-2.5 rounded-xl border bg-card px-4 py-1.5">
      <button
        type="button"
        data-staging-open={script.id}
        disabled={!job?.plan}
        onClick={onOpen}
        className="-ml-1 flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
      >
        <span className="text-xs text-muted-foreground tabular-nums">#{number}</span>
        <span className="min-w-0 truncate text-muted-foreground">{script.title}</span>
        {job?.plan && (
          <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      <span className="shrink-0 text-xs">
        {finished ? (
          <VideoLength length={finished} />
        ) : (
          <span className="text-muted-foreground tabular-nums">
            {formatSeconds(scriptSeconds(script, seriesTargetSec))}
          </span>
        )}
      </span>
      <Button
        variant="ghost-muted"
        size="sm"
        render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
      >
        Xem video
        <ArrowRight />
      </Button>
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
  const { job, staging, ready, facts, viewable } = card;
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
          data-staging-open={script.id}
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
            {card.overBudget}
          </div>
          <div className="mt-2 flex flex-wrap items-end justify-end gap-x-3 gap-y-1">
            <ul className="flex min-w-0 grow basis-56 flex-col gap-0.5 text-xs tabular-nums">
              {facts && factLines(facts, card.seconds).map((line) => <li key={line}>{line}</li>)}
              {script.notShortened && (
                <li className="text-destructive-foreground">Chưa rút gọn được</li>
              )}
            </ul>
            {open && (
              <Button variant="ghost-muted" size="xs" className="-mr-2 -mb-1" onClick={open}>
                Xem {scenes} cảnh
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
            {card.status}
            <span className="ml-auto flex items-center gap-2.5 text-sm">{card.action}</span>
          </div>
          {job?.planning && (
            <PlanningSteps
              className="mt-2"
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
  "grid grid-cols-[auto_minmax(8rem,1fr)_auto_auto] @3xl:grid-cols-[auto_minmax(8rem,1fr)_repeat(6,auto)_auto] @5xl:grid-cols-[auto_minmax(8rem,1fr)_repeat(7,auto)_auto]";
const WIDE_CELL = "hidden @3xl:block text-right";
const WIDEST_CELL = "hidden @5xl:block text-right";

function StagingRows({
  scripts,
  number,
  ...shared
}: Shared & { scripts: Script[]; number: (script: Script) => number }) {
  return (
    <div className={cn(ROW_GRID, "gap-x-4 text-sm")}>
      <div className="col-span-full grid grid-cols-subgrid border-b px-3 pb-1.5 text-xs text-muted-foreground">
        <span />
        <span />
        <span>Giá</span>
        <span className={WIDE_CELL}>Cảnh</span>
        <span className={WIDEST_CELL}>Độ dài</span>
        <span className={WIDE_CELL}>Khung hình</span>
        <span className={WIDE_CELL}>Ảnh mới</span>
        <span className={WIDE_CELL}>Giây nói</span>
        <span className={WIDE_CELL}>Giây động</span>
        <span />
      </div>
      {scripts.map((script) => (
        <StagingRow key={script.id} {...shared} script={script} number={number(script)} />
      ))}
    </div>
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
  const { job, staging, ready, facts, viewable } = card;
  const open = viewable ? () => onOpen(script.id) : undefined;
  const cell = (value: number | null | undefined, unit = "") =>
    value === null || value === undefined ? "—" : `${value}${unit}`;
  return (
    <div
      className="col-span-full grid grid-cols-subgrid items-center border-b px-3 py-1.5 tabular-nums last:border-b-0"
      {...planningWork(script, staging, job)}
    >
      <span className="text-xs text-muted-foreground">#{number}</span>
      <span className="min-w-0">
        <button
          type="button"
          data-staging-open={script.id}
          disabled={!open}
          onClick={open}
          className="-mx-1 block max-w-full cursor-pointer truncate rounded-md px-1 py-1 text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:no-underline"
        >
          {script.title}
          {script.version && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              bản {script.version}
            </span>
          )}
        </button>
      </span>
      {ready ? (
        <>
          <span>{card.price}</span>
          <span className={WIDE_CELL}>{cell(facts?.scenes)}</span>
          <span className={WIDEST_CELL}>{formatSeconds(card.seconds)}</span>
          <span className={WIDE_CELL}>{cell(facts?.onScreen)}</span>
          <span className={WIDE_CELL}>{cell(facts?.newPictures)}</span>
          <span className={WIDE_CELL}>{cell(facts?.speakingSec)}</span>
          <span className={WIDE_CELL}>{cell(facts?.movingSec)}</span>
        </>
      ) : (
        <span className="col-start-3 col-end-[-2] flex items-center gap-2">
          {card.status}
          {job?.planning && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {job.planningSteps?.at(-1)}
            </span>
          )}
          <span className="ml-auto flex items-center">{card.action}</span>
        </span>
      )}
      <span className="flex items-center justify-end gap-1.5">
        <CardMenu
          sessionId={sessionId}
          script={script}
          canRestage={placeReady && staging.status === "ready"}
          onRestage={() => card.stage(true)}
        />
      </span>
      {(card.overBudget || card.error || script.notShortened) && ready && (
        <span className="col-start-2 col-end-[-1] flex flex-wrap items-center gap-2 pb-1 text-xs">
          {script.notShortened && (
            <span className="text-destructive-foreground">Chưa rút gọn được</span>
          )}
          {card.overBudget}
        </span>
      )}
      {card.error && (
        <span className="col-start-2 col-end-[-1] pb-1 text-xs text-destructive-foreground">
          {card.error}
        </span>
      )}
    </div>
  );
}

export function StagingToolbar({ sessionId }: { sessionId: string }) {
  const batch = useBatch(sessionId);
  const commit = useCommitToVideos(sessionId);
  const placeReady = useHasPlace(sessionId);
  const placeIds = useSeriesPlaceIds(sessionId);
  const [pickingPlace, setPickingPlace] = useState(false);
  const preferredLayout = usePreferredLayout();
  const focused = Boolean(useSearch({ from: "/sessions/$sessionId/staging" }).video);
  const { error, run } = useAction();
  if (!batch) return null;
  const { unstarted, toStage, toCommit } = onStagingStep(batch);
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
      {unstarted.length > 0 && !focused && (
        <LayoutToggle sessionId={sessionId} layout={layoutFor(unstarted.length, preferredLayout)} />
      )}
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
