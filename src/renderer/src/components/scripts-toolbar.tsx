import { boardOrder } from "@shared/board";
import { orderOpen } from "@shared/make-order";
import { committedIds, finishedScripts } from "@shared/ready-check";
import { stageable } from "@shared/staging-status";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useBoard, useBoardView, useStacks } from "@/lib/board";
import { stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { useVideoJobs } from "@/lib/video-jobs";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { AssetPicker } from "./asset-picker";
import { ScriptsBudget, scriptsOf } from "./budget-bar";
import {
  OrderHold,
  type OrderVideos,
  ReadyCheckDialog,
  useMakeVideos,
  useSeriesPlaceIds,
} from "./ready-check";
import { StackToggle } from "./stack-toggle";
import { Button } from "./ui/button";

export function ScriptsToolbar({
  sessionId,
  approved,
  only,
}: {
  sessionId: string;
  approved?: boolean;
  only?: string;
}) {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const session = useWorkspace().sessions.find((s) => s.id === sessionId);
  const navigate = useNavigate();
  const [view] = useBoardView(sessionId);
  const places = useSeriesPlaces(sessionId);
  const placeReady = places.reference !== null;
  const placeIds = useSeriesPlaceIds(sessionId);
  const make = useMakeVideos({ sessionId });
  const { hidden, stacked, canStack } = useStacks(sessionId);
  const [pickingPlace, setPickingPlace] = useState(false);
  const { error, run } = useAction();
  if (!board || !session) return null;
  const scripts = boardOrder(board.scripts);
  const writing = scripts.some((s) => s.status === "writing");
  const chatting = board.messages.some((m) => m.pending);
  const staging = finishedScripts(board.scripts).map((s) => ({
    id: s.id,
    ...stagingOf(jobs?.jobs.get(s.id), s, places),
  }));
  const inScope = (id: string) => (only ? id === only : !hidden.has(id));
  const toStage = staging.filter((s) => s.canStage && inScope(s.id)).map((s) => s.id);
  const staged = staging.some((s) => s.status === "ready" || s.status === "staging");
  const committed = committedIds(session, board.scripts);
  const unsent = finishedScripts(board.scripts).filter(
    (s) => stageable(s) && !committed.includes(s.id) && inScope(s.id),
  );
  const selected = only ? [] : unsent.filter((s) => view.selection.includes(s.id));
  const toOrder = (selected.length ? selected : unsent).map((s) => s.id);
  const busy = writing || chatting;
  const ordering = orderOpen(session.order);
  const stageAll = () =>
    run(async () => {
      if (placeReady) await api.invoke("video:stage", { sessionId, scriptIds: toStage });
      await navigate({
        to: "/sessions/$sessionId/staging",
        params: { sessionId },
        search: only ? { video: only } : {},
      });
    });
  const order: OrderVideos = async (scriptIds, shownMaxUsd) => {
    await api.invoke("video:order", { sessionId, scriptIds, shownMaxUsd });
    await navigate({
      to: "/sessions/$sessionId/videos",
      params: { sessionId },
      search: only ? { video: only } : {},
    });
  };
  const addPlaces = (environmentIds: string[]) =>
    run(async () => {
      await api.invoke("series:update", { id: session.seriesId, environmentIds });
      await refreshWorkspace();
    });

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canStack && !only && <StackToggle on={stacked} />}
      {error && <span className="text-xs text-destructive-foreground">{error}</span>}
      {!only && (
        <ScriptsBudget
          sessionId={sessionId}
          scriptIds={unsent.map((s) => s.id)}
          scripts={scriptsOf(board.scripts)}
          disabled={busy}
        />
      )}
      {only ? null : toStage.length > 0 || writing ? (
        <Button
          variant={toOrder.length > 0 ? "outline" : "default"}
          disabled={busy || toStage.length === 0}
          onClick={stageAll}
        >
          Dàn dựng{toStage.length > 0 && ` ${toStage.length}`}
          <span className="@max-3xl:hidden">kịch bản</span>
        </Button>
      ) : staged ? (
        <Button
          variant="outline"
          className="@max-3xl:hidden"
          render={<Link to="/sessions/$sessionId/staging" params={{ sessionId }} />}
        >
          Xem dàn dựng
          <ArrowRight />
        </Button>
      ) : (
        approved && (
          <Button
            variant="outline"
            className="@max-3xl:hidden"
            render={<Link to="/sessions/$sessionId/videos" params={{ sessionId }} />}
          >
            Xem video
            <ArrowRight />
          </Button>
        )
      )}
      {toOrder.length > 0 &&
        (!placeReady ? (
          <Button onClick={() => setPickingPlace(true)}>Thêm bối cảnh</Button>
        ) : busy ? (
          <Button disabled>{only ? "Tạo video" : `Tạo ${toOrder.length} video`}</Button>
        ) : make.needsCheck(toOrder) ? (
          <Button disabled={ordering} onClick={() => make.open(toOrder)}>
            {only ? "Tạo video" : `Tạo ${toOrder.length} video`}
            <ArrowRight />
          </Button>
        ) : (
          <OrderHold
            sessionId={sessionId}
            scriptIds={toOrder}
            onOrder={order}
            disabled={ordering}
            one={Boolean(only)}
          />
        ))}
      <AssetPicker
        kind="environment"
        open={pickingPlace}
        onOpenChange={setPickingPlace}
        selected={placeIds}
        onConfirm={addPlaces}
      />
      <ReadyCheckDialog
        sessionId={sessionId}
        scope={make.scope ?? []}
        open={make.scope !== null}
        onOpenChange={(next) => {
          if (!next) make.close();
        }}
        onOrder={order}
      />
    </div>
  );
}
