import { priceWithSpentUsd, waitsForBudgetChoice } from "@shared/cost/budget-batch";
import { costToFinishUsd, inFlightUsd, stillToPayUsd } from "@shared/cost/estimate";
import { estimateText, moneyText, paidSoFar } from "@shared/cost/table";
import { failedUnpaid, videoUntouched } from "@shared/edit-in-place";
import { mediaUrl, type Script } from "@shared/ipc";
import { orderOpen, unsettledIds } from "@shared/make-order";
import { inGroups, RECOMMENDED_LABEL } from "@shared/model-groups";
import { MODEL_KINDS } from "@shared/models";
import { scriptSeconds } from "@shared/pace";
import { stillOwedHint } from "@shared/paid-work";
import { refusedLines, refusedLineText } from "@shared/refused-words";
import { readyToMake } from "@shared/staging-status";
import { finishedLength } from "@shared/tempo";
import { canFix, canRestore, MADE_THE_OLD_WAY, previousIsNewer } from "@shared/video-fix";
import {
  followSeriesModels,
  jobPhase,
  modelsOf,
  onlyRefusedLinesLeft,
  type StepAverages,
  stopsForPreview,
  type VideoJob,
} from "@shared/video-job";
import type { VideoModelId } from "@shared/video-models";
import { useNavigate } from "@tanstack/react-router";
import {
  Copy,
  Ellipsis,
  History,
  LoaderCircle,
  MessageSquarePlus,
  Pause,
  Pencil,
  Play,
  RotateCw,
  WandSparkles,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { editAsNewVersion, mentionInChat } from "@/lib/board";
import { requestScene } from "@/lib/scene-request";
import { STAGE_LABEL, stagingOf, useSeriesPlaces } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { markHeard, useClipRates, useHeard } from "@/lib/video-jobs";
import { useSeriesTargetSec, useSessionBookends, useWorkspace } from "@/lib/workspace";
import { agentWork } from "@/lib/wow-mode";
import { AtCeilingActions, OverBudgetChoices } from "../budget-bar";
import { Facts } from "../facts";
import { LivePlanFold } from "../live-plan";
import { priceOfThisHold } from "../make-all";
import { SUBMENU_POPUP } from "../models-chip";
import type { useMakeVideos } from "../ready-check";
import { PlanningSteps } from "../shot-brief";
import { TempoMenu } from "../tempo-menu";
import { Button } from "../ui/button";
import { ButtonPrice, HoldButton } from "../ui/hold-button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { BookendsNote, VideoLength } from "../video-length";
import { OpenedHeader, VideoParts } from "../video-parts";
import type { ListPlace } from "../video-table";
import {
  hasPlanTable,
  MakingSteps,
  MakingTime,
  ModelsRow,
  recutting,
  StatusFacts,
} from "./progress";
import { JobBody } from "./redo";

export const STOP_HOLD_MS = 1200;

export type VideoCardOpening =
  | { place: ListPlace; onOpen?: undefined }
  | { place?: undefined; onOpen: () => void };

export type VideoCardProps = VideoCardOpening & {
  sessionId: string;
  script: Script;
  number: number;
  job: VideoJob | null;
  averages: StepAverages;
  make: ReturnType<typeof useMakeVideos>;
  subtitles: boolean;
  onAnother: (scriptId: string) => void;
};

export function VideoCard({
  sessionId,
  script,
  number,
  job: saved,
  averages,
  make,
  subtitles,
  onAnother,
  place,
  onOpen,
}: VideoCardProps) {
  const { error, run } = useAction();
  const navigate = useNavigate();
  const seriesTargetSec = useSeriesTargetSec(sessionId);
  const bookends = useSessionBookends(sessionId);
  const places = useSeriesPlaces(sessionId);
  const rates = useClipRates();
  const job = saved && followSeriesModels(saved, make.models);
  const active = job?.status === "running" || job?.status === "waiting";
  const ids = { sessionId, scriptId: script.id };
  const stagingFailedBeforeSpending = Boolean(job && failedUnpaid(job));
  const staging = stagingOf(job, script, places);
  const stageThis = () =>
    run(() => api.invoke("video:stage", { sessionId, scriptIds: [script.id] }));
  const playhead = useRef(0);
  const oldWay = Boolean(job?.dubbed);
  const order = useWorkspace().sessions.find((s) => s.id === sessionId)?.order;
  const waitingInOrder = orderOpen(order) && unsettledIds(order).includes(script.id);

  const length = job?.status === "done" && job.final ? finishedLength(job) : null;
  const shownCost = job ? moneyText(paidSoFar(job)) : null;

  let cost: string | null = null;
  let costLeft: string | null = null;
  let action: ReactNode = null;
  if (staging.status === "staging") {
    action = (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        ~1–2 phút
      </span>
    );
  } else if (!job || job.status === "idle") {
    action = waitingInOrder ? null : job && readyToMake(job, script, places) ? (
      make.budgetUsd !== undefined && waitsForBudgetChoice(job, make.budgetUsd, rates) ? (
        <OverBudgetChoices
          sessionId={sessionId}
          scriptId={script.id}
          usd={costToFinishUsd(job, rates) ?? 0}
          fitted={Boolean(job.fitToBudget)}
        />
      ) : (
        <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
          {stopsForPreview(job) ? "Giữ để tạo các cảnh chính" : "Giữ để tạo video"}
          <ButtonPrice>{priceOfThisHold(job, rates)}</ButtonPrice>
        </HoldButton>
      )
    ) : staging.canStage ? (
      <Button variant="outline" onClick={stageThis}>
        {STAGE_LABEL[staging.status]}
      </Button>
    ) : null;
  } else if (active) {
    const left = stillToPayUsd(job, rates);
    cost = shownCost;
    costLeft = shownCost !== null && left !== null ? `còn ${estimateText(left)}` : null;
    action = (
      <HoldButton
        tone="stop"
        ms={STOP_HOLD_MS}
        hint={stillOwedHint(inFlightUsd(job, rates))}
        onHold={() => run(() => api.invoke("video:stop", ids))}
      >
        Dừng
      </HoldButton>
    );
  } else if (job.atCeiling) {
    cost = shownCost;
    action = <AtCeilingActions ids={ids} neededUsd={job.atCeiling.neededUsd} run={run} />;
  } else if (make.budgetUsd !== undefined && waitsForBudgetChoice(job, make.budgetUsd, rates)) {
    cost = shownCost;
    action = (
      <OverBudgetChoices
        sessionId={sessionId}
        scriptId={script.id}
        usd={priceWithSpentUsd(job, rates)}
        fitted={false}
        stagesAgain={false}
      />
    );
  } else if (job.status === "review") {
    cost = hasPlanTable(job) ? null : shownCost;
    action = (
      <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
        Giữ để tạo video
        <ButtonPrice>{priceOfThisHold(job, rates)}</ButtonPrice>
      </HoldButton>
    );
  } else if (job.status === "done") {
    cost = shownCost;
    action = (
      <Button variant="outline" onClick={() => run(() => api.invoke("video:save", ids))}>
        Tải xuống
      </Button>
    );
  } else if (stagingFailedBeforeSpending) {
    action = staging.canStage ? (
      <Button variant="outline" onClick={stageThis}>
        {STAGE_LABEL[staging.status]}
      </Button>
    ) : null;
  } else if (onlyRefusedLinesLeft(job)) {
    cost = shownCost;
  } else {
    cost = shownCost;
    action = (
      <HoldButton tone="outline" onHold={() => run(() => api.invoke("video:start", ids))}>
        {stopsForPreview(job) ? "Giữ để tạo các cảnh chính" : "Giữ để tạo tiếp"}
        <ButtonPrice>{priceOfThisHold(job, rates)}</ButtonPrice>
      </HoldButton>
    );
  }

  const fixOrTalk = Boolean(job && !oldWay && job.status !== "idle" && job.status !== "waiting");
  const restorable = Boolean(job && canRestore(job));
  const anotherTake = Boolean(job && !oldWay && job.status !== "idle");
  const usedSpeech = job ? modelsOf(job).speech : null;
  const speechChoices = MODEL_KINDS.find((k) => k.kind === "speech")?.models ?? [];
  const makeAnother = (speech: VideoModelId) =>
    run(async () => onAnother(await api.invoke("video:another", { ...ids, speech })));
  const menu = (
    <Menu>
      <MenuTrigger render={<Button variant="ghost-muted" size="icon-sm" aria-label="Thêm" />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem
          onClick={() =>
            run(async () => {
              const copy = await editAsNewVersion(sessionId, script.id);
              await navigate({
                to: "/sessions/$sessionId/scripts",
                params: { sessionId },
                search: { script: copy },
              });
            })
          }
        >
          <Pencil />
          Sửa kịch bản
        </MenuItem>
        {oldWay && (
          <MenuItem onClick={() => run(() => api.invoke("video:remake", ids))}>
            <RotateCw />
            Tạo lại video
          </MenuItem>
        )}
        {fixOrTalk && job && (
          <MenuItem onClick={() => mentionInChat(sessionId, [script.id])}>
            {canFix(job) ? <WandSparkles /> : <MessageSquarePlus />}
            {canFix(job) ? "Sửa video" : "Nhắc trong chat"}
          </MenuItem>
        )}
        {restorable && job && (
          <MenuItem onClick={() => run(() => api.invoke("video:restore", ids))}>
            <History />
            {previousIsNewer(job) ? "Bản sau" : "Bản trước"}
          </MenuItem>
        )}
        {anotherTake && (
          <>
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger>
                <Copy aria-hidden />
                <span className="flex-1 pr-3">Tạo bản khác</span>
              </MenuSubTrigger>
              <MenuPopup side="inline-end" align="start" className={SUBMENU_POPUP}>
                {inGroups(speechChoices).map((group, index) => (
                  <MenuGroup key={group.label ?? index}>
                    {group.label && <MenuGroupLabel>{group.label}</MenuGroupLabel>}
                    {group.models.map((model) => (
                      <MenuItem
                        key={model.id}
                        onClick={() => makeAnother(model.id as VideoModelId)}
                      >
                        {model.name}
                        {model.recommended && (
                          <span className="text-xs text-muted-foreground">{RECOMMENDED_LABEL}</span>
                        )}
                        {model.id === usedSpeech && (
                          <span className="ml-auto pl-4 text-xs text-muted-foreground">
                            đang dùng
                          </span>
                        )}
                      </MenuItem>
                    ))}
                  </MenuGroup>
                ))}
              </MenuPopup>
            </MenuSub>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
  return (
    <li
      data-video-card={script.id}
      data-motion-key={script.id}
      className={cn(!place && "scroll-mt-16 rounded-xl border bg-card p-4")}
      {...agentWork(
        `staging:${script.id}`,
        staging.status === "staging" && (job?.planningSteps?.at(-1) ?? "Đọc kịch bản"),
        "director",
      )}
    >
      {place ? (
        <OpenedHeader
          sessionId={sessionId}
          script={script}
          number={number}
          place={place}
          current="videos"
          previousLabel="Video trước"
          nextLabel="Video sau"
          marks={
            script.version && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                bản {script.version}
              </span>
            )
          }
          menu={menu}
        >
          {action}
        </OpenedHeader>
      ) : (
        <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="w-5 text-xs text-muted-foreground tabular-nums">#{number}</span>
          <h3 className="flex min-w-32 flex-1 items-baseline font-semibold">
            <button
              type="button"
              data-video-open={script.id}
              onClick={onOpen}
              className="-mx-1 min-w-0 cursor-pointer truncate rounded-md px-1 text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {script.title}
            </button>
            {script.version && (
              <span className="ml-1.5 shrink-0 text-xs font-normal text-muted-foreground">
                bản {script.version}
              </span>
            )}
          </h3>
          <VideoParts sessionId={sessionId} script={script} current="videos" />
          {action}
          {menu}
        </div>
      )}
      <div className={cn(place && "mx-auto max-w-5xl px-12 pt-2 pb-12")}>
        <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1 pl-7.5 text-xs">
          {oldWay ? (
            <span className="text-muted-foreground">{MADE_THE_OLD_WAY}</span>
          ) : (
            <ModelsRow
              job={job}
              series={make.models}
              onPick={(kind, id) => run(() => api.invoke("video:models", { ...ids, kind, id }))}
            />
          )}
          {job?.status === "done" && <MakingTime job={job} subtitles={subtitles} />}
          {length && <VideoLength length={length} />}
          {length && <BookendsNote bookends={bookends} />}
          {(job?.final || job?.previous?.final) && (
            <TempoMenu
              value={job.tempo}
              onChange={(tempo) => run(() => api.invoke("video:tempo", { ...ids, tempo }))}
            />
          )}
          <StatusFacts
            job={job}
            seconds={scriptSeconds(script, seriesTargetSec)}
            staging={staging}
            averages={averages}
            className={cn(
              "text-muted-foreground tabular-nums",
              (job?.status === "failed" || (job?.status === "done" && job.recutError)) &&
                "text-destructive-foreground",
            )}
          />
          {cost && !hasPlanTable(job as VideoJob) && (
            <Facts
              parts={[`Đã chi ${cost}`, costLeft]}
              className="text-muted-foreground tabular-nums"
            />
          )}
          {job?.offline && active && (
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={() => run(() => api.invoke("video:start", ids))}
            >
              <RotateCw />
              Thử lại
            </Button>
          )}
          {error && <span className="text-destructive-foreground">{error}</span>}
          {job?.dialogue && (
            <span className="ml-auto">
              <DialogueButton key={job.dialogue} job={job} />
            </span>
          )}
        </div>
        {job && <RefusedLines job={job} />}
        {job?.planningSteps && (job.planning || jobPhase(job) === "plan") && (
          <PlanningSteps steps={job.planningSteps} className="mt-2 ml-7.5" />
        )}
        {job &&
          (((job.status === "running" || job.status === "waiting") && jobPhase(job) !== "plan") ||
            recutting(job)) && <MakingSteps job={job} subtitles={subtitles} />}
        {job && hasPlanTable(job) && (!videoUntouched(job) || staging.status === "ready") && (
          <LivePlanFold job={job} />
        )}
        {job && job.status !== "idle" && (
          <JobBody job={job} number={number} run={run} playhead={playhead} />
        )}
      </div>
    </li>
  );
}

function RefusedLines({ job }: { job: VideoJob }) {
  const { error, run } = useAction();
  const [asking, setAsking] = useState<number | null>(null);
  const refused = refusedLines(job);
  if (!refused.length) return null;
  const suggest = (line: number) =>
    run(async () => {
      setAsking(line);
      try {
        const { text } = await api.invoke("video:suggest-words", {
          sessionId: job.sessionId,
          scriptId: job.scriptId,
          line,
        });
        requestScene({ scriptId: job.scriptId, line, ...(text ? { words: text } : {}) });
      } finally {
        setAsking(null);
      }
    });
  return (
    <div className="mt-1 flex flex-col gap-1 pl-7.5 text-xs">
      {refused.map((r) => (
        <div key={r.line} className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 text-destructive-foreground">{refusedLineText(r)}</span>
          <Button
            variant="outline"
            size="xs"
            disabled={asking !== null}
            onClick={() => suggest(r.line)}
          >
            {asking === r.line ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}
            Gợi ý lời khác
          </Button>
        </div>
      ))}
      {error && <span className="text-destructive-foreground">{error}</span>}
    </div>
  );
}

function DialogueButton({ job }: { job: VideoJob }) {
  const key = `${job.sessionId}/${job.scriptId}`;
  const heard = useHeard(key);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );
  const toggle = () => {
    markHeard(key);
    if (!audio.current) {
      audio.current = new Audio(
        mediaUrl.video(job.sessionId, job.scriptId, job.dialogue as string),
      );
      audio.current.onended = () => setPlaying(false);
      audio.current.onpause = () => setPlaying(false);
      audio.current.onplay = () => setPlaying(true);
    }
    const clip = audio.current;
    if (clip.paused) clip.play().catch(() => setPlaying(false));
    else clip.pause();
  };
  return (
    <Button variant="outline" size="xs" className={cn(!heard && "ring-out")} onClick={toggle}>
      {playing ? <Pause /> : <Play />}
      Lời thoại
    </Button>
  );
}
