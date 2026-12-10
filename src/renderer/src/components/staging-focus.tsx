import type { BatchBudget } from "@shared/cost/budget-batch";
import { unstarted } from "@shared/edit-in-place";
import type { Asset, Script } from "@shared/ipc";
import { NO_PLACE } from "@shared/series-place";
import { frameInventory } from "@shared/staging-facts";
import type { VideoJob } from "@shared/video-job";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, PenLine, X } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
import { BoardToast } from "./board-notice";
import type { Batch } from "./make-all";
import { ReadyCheckDialog } from "./ready-check";
import { PlanningSteps, rewordedText, useNamedNote } from "./shot-brief";
import { CardMenu, planningWork, useCard, Versions } from "./staging-card";
import { Planned } from "./staging-focus/outline";
import type { Selection } from "./staging-focus/shared";
import { single } from "./staging-focus/shared";
import { StagingPrice } from "./staging-price";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { OpenedHeader } from "./video-parts";
import type { ListPlace } from "./video-table";

export function StagingFocus({
  sessionId,
  script,
  number,
  batch,
  budget,
  placeReady,
  scene,
  onScene,
  place,
}: {
  sessionId: string;
  script: Script;
  number: number;
  batch: Batch;
  budget: BatchBudget | null;
  placeReady: boolean;
  scene: number | null;
  onScene: (scene: number) => void;
  place: ListPlace;
}) {
  const card = useCard(sessionId, script, batch, budget, placeReady);
  const { job, staging } = card;
  const started = staging.status === "started";
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [wishesOpen, setWishesOpen] = useState(false);
  const planned = job?.plan && !job.planning ? job : null;
  const inventory = planned ? frameInventory(planned) : [];
  const whole = (planned?.direction ?? []).filter((d) => !d.words);
  const summary = script.staging?.trim() ?? "";
  const stagedPlace = useAddedPlace(sessionId, planned);
  const [selection, setSelection] = useState<Selection>(() =>
    single(Math.max(0, Math.min((scene ?? 1) - 1, (planned?.shots.length ?? 1) - 1)), planned),
  );
  const { error: noteError, run } = useAction();
  const openVideo = useNavigate();
  const commit = async (ids: string[]) => {
    await api.invoke("session:approve", sessionId, ids);
    await openVideo({
      to: "/sessions/$sessionId/videos",
      params: { sessionId },
      search: { video: script.id },
    });
  };
  const toVideo = placeReady && !batch.committed.includes(script.id);
  const makeThis = () =>
    batch.make.needsCheck([script.id])
      ? batch.make.open([script.id])
      : run(() => commit([script.id]));
  const unstaged = staging.status === "none" && placeReady && !script.changing && !planned;
  const editableStatus =
    staging.status === "ready" ||
    (staging.status === "outdated" && staging.reasons.every((r) => r === "wishes"));

  return (
    <section
      aria-label={`Dàn dựng #${number}`}
      className="flex h-full min-h-0 flex-col"
      {...planningWork(script, staging, job)}
    >
      <OpenedHeader
        sessionId={sessionId}
        script={script}
        number={number}
        place={place}
        current="staging"
        previousLabel="Video trước"
        nextLabel="Video sau"
        marks={
          <Versions
            sessionId={sessionId}
            script={script}
            batch={batch}
            onPick={(member) => place.show(member.id)}
          />
        }
        menu={
          <CardMenu
            sessionId={sessionId}
            script={script}
            canRestage={placeReady && staging.status === "ready"}
            onRestage={() => card.stage(true)}
          />
        }
      >
        {card.ready ? (
          <>
            {card.price}
            {card.overBudget}
            {toVideo && (
              <Button size="sm" onClick={makeThis}>
                Tạo video
                <ArrowRight />
              </Button>
            )}
          </>
        ) : started && job ? (
          <StagingPrice job={job} line={null} budgetUsd={null} />
        ) : (
          !unstaged && (
            <>
              {card.status}
              {card.action}
            </>
          )
        )}
      </OpenedHeader>
      {planned && (summary || whole.length > 0 || stagedPlace) && (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
          {stagedPlace && <PlaceName place={stagedPlace} />}
          {summary && (
            <Button
              variant="ghost-muted"
              size="xs"
              aria-expanded={summaryOpen}
              className={cn(summaryOpen && "bg-accent text-foreground")}
              onClick={() => setSummaryOpen(!summaryOpen)}
            >
              Mô tả chung
            </Button>
          )}
          {whole.length > 0 && (
            <Button
              variant="ghost-muted"
              size="xs"
              aria-expanded={wishesOpen}
              className={cn(wishesOpen && "bg-accent text-foreground")}
              onClick={() => setWishesOpen(!wishesOpen)}
            >
              Yêu cầu cả video ({whole.length})
            </Button>
          )}
        </div>
      )}
      {planned && summaryOpen && summary && <Summary text={summary} />}
      {planned && wishesOpen && whole.length > 0 && (
        <Wishes
          wishes={whole}
          onRemove={
            unstarted(planned)
              ? (at) =>
                  run(() =>
                    api.invoke("video:direct", { sessionId, scriptId: script.id, want: "", at }),
                  )
              : undefined
          }
        />
      )}
      {planned?.reworded && unstarted(planned) && staging.status !== "outdated" && (
        <Notice text={rewordedText(planned.reworded)} />
      )}
      {(card.error || noteError) && <Notice text={card.error ?? noteError ?? ""} failed />}
      {job?.planning ? (
        <div className="px-6 py-5">
          <PlanningSteps steps={job.planningSteps?.length ? job.planningSteps : ["Đọc kịch bản"]} />
        </div>
      ) : planned ? (
        <Planned
          sessionId={sessionId}
          script={script}
          job={planned}
          inventory={inventory}
          editableStatus={editableStatus}
          outdated={staging.status === "outdated"}
          selection={selection}
          onSelection={(next) => {
            setSelection(next);
            onScene(next.active + 1);
          }}
          onBack={place.onBack}
        />
      ) : unstaged ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          {card.status}
          <Button onClick={() => card.stage()}>Dàn dựng</Button>
        </div>
      ) : (
        !placeReady && <Notice text={NO_PLACE} />
      )}
      <ReadyCheckDialog
        sessionId={sessionId}
        scope={batch.make.scope ?? []}
        open={batch.make.scope !== null}
        onOpenChange={(next) => {
          if (!next) batch.make.close();
        }}
        onCommit={commit}
      />
      <BoardToast sessionId={sessionId} />
    </section>
  );
}

function useAddedPlace(sessionId: string, job: VideoJob | null): Asset | null {
  const { sessions, series, assets } = useWorkspace();
  const seriesId = sessions.find((s) => s.id === sessionId)?.seriesId;
  if (!job?.useEnvironment || !series.find((s) => s.id === seriesId)?.inventPlaces) return null;
  return assets.find((a) => a.id === job.placeId) ?? null;
}

function PlaceName({ place }: { place: Asset }) {
  return (
    <span className="mr-2 flex min-w-0 items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">Bối cảnh</span>
      <span className="truncate">{place.name}</span>
      {place.images.length === 0 && <Badge variant="outline">Mới</Badge>}
    </span>
  );
}

function Summary({ text }: { text: string }) {
  const named = useNamedNote(text);
  return (
    <div className="border-b px-6 py-3">
      <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-line" data-selectable>
        {named}
      </p>
    </div>
  );
}

function Wishes({
  wishes,
  onRemove,
}: {
  wishes: { at: string; want: string }[];
  onRemove: ((at: string) => void) | undefined;
}) {
  return (
    <ul className="flex flex-col gap-1 border-b px-6 py-3 text-sm">
      {wishes.map((d) => (
        <li key={d.at} className="flex items-start gap-2">
          <PenLine className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1" data-selectable>
            {d.want}
          </span>
          {onRemove && (
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label="Bỏ"
              onClick={() => onRemove(d.at)}
            >
              <X />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Notice({ text, failed }: { text: string; failed?: boolean }) {
  if (!text) return null;
  return (
    <p
      className={cn(
        "border-b px-6 py-2 text-xs",
        failed ? "text-destructive-foreground" : "text-muted-foreground",
      )}
    >
      {text}
    </p>
  );
}
