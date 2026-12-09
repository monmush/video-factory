import { directionAt } from "@shared/direction";
import { unstarted } from "@shared/edit-in-place";
import { type Asset, mediaUrl, type Script } from "@shared/ipc";
import { cleanWords, draftOf, scriptLineOf } from "@shared/line-words";
import type { Reworded } from "@shared/reworded";
import { sceneBrief, sceneFraming, sceneMoves, sceneSeconds, spokenParts } from "@shared/scene";
import {
  MERGE_WISH,
  type MergeSide,
  mergeAt,
  mergeSideOf,
  type SceneAction,
  sceneAction,
} from "@shared/scene-actions";
import { stagedWithoutPlace } from "@shared/series-place";
import { wordsChangeable } from "@shared/video-fix";
import { frameFor, type JobFrame, type JobShot, jobPace, type VideoJob } from "@shared/video-job";
import { Pencil, PenLine, Trash2, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { api } from "@/lib/api";
import { lineSavedNotice, removeScriptLine, showBoardNotice } from "@/lib/board-notice";
import { withOccurrenceKeys } from "@/lib/occurrence-keys";
import { rememberScenesOpen, scenesOpen } from "@/lib/scenes-open";
import { stagingOf, useSeriesPlaceId } from "@/lib/staging";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useVideoJobs } from "@/lib/video-jobs";
import { useWordsOnVideo } from "@/lib/words-on-video";
import { useWorkspace } from "@/lib/workspace";
import { AssetThumb, thumbShape } from "./asset-picker";
import { ImageViewer } from "./image-viewer";
import { LineEditor } from "./line-editor";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

const STEPS_IN_VIEW = 4;

export function PlanningSteps({ steps, className }: { steps: string[]; className?: string }) {
  const shown = withOccurrenceKeys(steps, (step) => step).slice(-STEPS_IN_VIEW);
  return (
    <ol className={cn("flex flex-col gap-1 border-l border-border pl-3 text-xs", className)}>
      {shown.map(({ item: step, key }, i) => {
        const latest = i === shown.length - 1;
        return (
          <li key={key} className={cn("line-in truncate", !latest && "text-muted-foreground/70")}>
            {latest ? <span className="shimmer-text">{step}</span> : step}
          </li>
        );
      })}
    </ol>
  );
}

export function ShotBrief({
  sessionId,
  script,
  job: given,
  firstScenes,
  className,
}: {
  sessionId: string;
  script: Script;
  job?: VideoJob | null;
  firstScenes?: number;
  className?: string;
}) {
  const jobs = useVideoJobs(sessionId);
  const { assets } = useWorkspace();
  const placeId = useSeriesPlaceId(sessionId);
  const job = given !== undefined ? given : (jobs?.jobs.get(script.id) ?? null);
  const { error, run } = useAction();
  const [editing, setEditing] = useState<number | null>(null);
  const [wordsAt, setWordsAt] = useState<number | null>(null);
  const wordsTyped = useRef("");
  const onVideo = useWordsOnVideo(sessionId);
  const [viewing, setViewing] = useState<number | null>(null);
  const viewedFrom = useRef<HTMLElement | null>(null);
  const [allOpen, setAllOpen] = useState(() => scenesOpen(script.id));
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const ids = { sessionId, scriptId: script.id };

  if (script.status !== "ready") return null;
  const staging = script.staging?.trim();
  const errorLine = error && <p className="text-xs text-destructive-foreground">{error}</p>;
  const { status, reasons } = stagingOf(job, script, placeId);

  if (job?.planning) {
    return (
      <div data-shot-brief className={cn("flex flex-col items-start gap-2", className)}>
        <PlanningSteps steps={job.planningSteps?.length ? job.planningSteps : ["Đọc kịch bản"]} />
        {errorLine}
      </div>
    );
  }

  if (!job?.plan || stagedWithoutPlace(job)) {
    if (!staging && !error) return null;
    return (
      <div data-shot-brief className={cn("flex flex-col items-start gap-2", className)}>
        {staging && <StagingNote text={staging} />}
        {errorLine}
      </div>
    );
  }

  const open = unstarted(job);
  const outdated = status === "outdated";
  const changed = open ? job.reworded : undefined;
  const changedScene = (i: number) => Array.isArray(changed?.scenes) && changed.scenes.includes(i);
  const keyframes = job.live?.plan.keyframes ?? [];
  const speakerOf = (shot: JobShot): Speaker => {
    const line = job.lines[shot.lineIndex];
    const character = assets.find((a) => a.id === (line?.characterId ?? shot.characterId));
    return {
      name: character?.name ?? line?.speaker ?? shot.speaker ?? "",
      character: character?.kind === "character" ? character : null,
    };
  };
  const isOpen = (shot: JobShot) => allOpen !== flipped.has(shot.index);
  const toggleScene = (shot: JobShot) =>
    setFlipped((was) => {
      const next = new Set(was);
      if (!next.delete(shot.index)) next.add(shot.index);
      return next;
    });
  const everyOpen = job.shots.every(isOpen);
  const toggleAll = () => {
    const next = !everyOpen;
    rememberScenesOpen(script.id, next);
    setAllOpen(next);
    setFlipped(new Set());
  };
  const folded = !showAll && firstScenes !== undefined && job.shots.length > firstScenes + 2;
  const shownShots = folded ? job.shots.slice(0, firstScenes) : job.shots;
  const whole = (job.direction ?? []).filter((d) => !d.words);
  const pendingWish = (shot: JobShot) => {
    const wanted = directionAt(job.direction, shot.text)?.want;
    if (!wanted || !job.stagedDirection) return undefined;
    return directionAt(job.stagedDirection, shot.text)?.want === wanted ? undefined : wanted;
  };
  const scenesEditable =
    open &&
    !script.changing &&
    (status === "ready" || (status === "outdated" && reasons.every((r) => r === "wishes")));
  const toMerge = (shot: JobShot) => mergeSideOf(pendingWish(shot));
  const actionOf = (shot: JobShot) =>
    scenesEditable && !toMerge(shot) ? sceneAction(job, script.lines, shot) : null;
  const act = (shot: JobShot, action: SceneAction) =>
    run(() =>
      action.kind === "merge"
        ? api.invoke("video:direct", { ...ids, words: shot.text, want: MERGE_WISH[action.into] })
        : removeScriptLine(sessionId, script.id, { index: action.index, was: action.was }),
    );
  const unmerge = (shot: JobShot) =>
    run(() => api.invoke("video:direct", { ...ids, words: shot.text, want: "" }));
  const reusedFrame = (shot: JobShot) => {
    const frame = frameFor(job, shot);
    return hasMaterial(frame) ? frame : undefined;
  };
  const pictures = [
    ...new Set(
      job.shots.flatMap((shot) => {
        const frame = reusedFrame(shot);
        return frame && !frame.fresh ? [frame.materialFile] : [];
      }),
    ),
  ];
  const pictureUrl = (file: string) => mediaUrl.material(job.seriesId, file);
  const setFresh = (frame: JobFrame, fresh: boolean) =>
    run(() => api.invoke("video:fresh-picture", { ...ids, frameId: frame.id, fresh }));
  const reusedPicture = (shot: JobShot) => {
    const frame = reusedFrame(shot);
    return frame && !frame.fresh ? pictureUrl(frame.materialFile) : null;
  };
  const reuseOf = (shot: JobShot) => {
    const frame = reusedFrame(shot);
    if (!frame || !open) return null;
    return (
      <SceneReuse
        picture={frame.fresh ? null : pictureUrl(frame.materialFile)}
        moving={Boolean(shot.materialClip)}
        onView={(from) => {
          viewedFrom.current = from;
          setViewing(pictures.indexOf(frame.materialFile));
        }}
        onFresh={scenesEditable ? (fresh) => setFresh(frame, fresh) : undefined}
      />
    );
  };
  const wordsJob = wordsChangeable(job) ? job : null;
  const lineWords = (shot: JobShot) =>
    draftOf(job, shot.lineIndex)?.text ?? job.lines[shot.lineIndex]?.text ?? "";
  const openWords = (shot: JobShot) => {
    wordsTyped.current = lineWords(shot);
    setWordsAt(shot.index);
  };
  const wordsToVideo = (shot: JobShot) => {
    setWordsAt(null);
    const text = cleanWords(wordsTyped.current);
    const current = cleanWords(job.lines[shot.lineIndex]?.text ?? "");
    if (text && text !== current) {
      void run(() => onVideo.draftAndOpen(script.id, shot.lineIndex, text));
    } else if (draftOf(job, shot.lineIndex)) {
      void run(() => api.invoke("video:draft-words", { ...ids, line: shot.lineIndex, text: "" }));
    }
  };
  const wordsAsNewVersion = (shot: JobShot) => {
    setWordsAt(null);
    const index = scriptLineOf(script.lines, shot.lineIndex);
    const was = index === null ? undefined : script.lines[index]?.text;
    const text = cleanWords(wordsTyped.current);
    if (index === null || was === undefined || !text || text === cleanWords(was)) return;
    void run(async () => {
      const saved = await api.invoke("board:edit-line", { ...ids, index, was, text });
      if (saved) showBoardNotice(sessionId, lineSavedNotice(saved, "Đã sửa lời thoại"));
    });
  };
  const wordsEditorOf = (shot: JobShot) =>
    wordsAt === shot.index && (
      <LineEditor
        label={`Lời thoại câu ${shot.lineIndex + 1}`}
        initial={lineWords(shot)}
        onChange={(text) => {
          wordsTyped.current = text;
        }}
        onSave={() => wordsAsNewVersion(shot)}
        onCancel={() => setWordsAt(null)}
        onVideo={() => wordsToVideo(shot)}
      />
    );
  const save = (shot: JobShot, value: string) => {
    setEditing(null);
    const want = value.replace(/\s+/g, " ").trim();
    const had = directionAt(job.direction, shot.text);
    if (want === (pendingWish(shot) ?? sceneBrief(shot) ?? "") || (!want && !had)) return;
    void run(() => api.invoke("video:direct", { ...ids, words: shot.text, want }));
  };

  return (
    <div data-shot-brief className={cn("@container/brief flex flex-col gap-3", className)}>
      {changed && !outdated && <RewordedNote changed={changed} />}
      {staging && <StagingNote text={staging} />}
      {whole.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {whole.map((d) => (
            <li key={d.at} className="flex items-center gap-1.5">
              <PenLine className="size-3 shrink-0" aria-hidden />
              <span className="min-w-0 truncate" title={d.want}>
                {d.want}
              </span>
              {open && (
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label="Bỏ"
                  onClick={() =>
                    run(() => api.invoke("video:direct", { ...ids, want: "", at: d.at }))
                  }
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button variant="ghost-muted" size="xs" className="-my-1" onClick={toggleAll}>
          {everyOpen ? "Thu gọn" : "Mở hết"}
        </Button>
      </div>
      <ol
        className={cn(
          "grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] @2xl/brief:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1fr)_auto_auto_auto]",
          outdated && "opacity-60",
        )}
      >
        {shownShots.map((shot) => (
          <Scene
            key={shot.index}
            shot={shot}
            seconds={sceneSeconds(shot, jobPace(job))}
            reworded={changedScene(shot.index)}
            speaker={speakerOf(shot)}
            framing={sceneFraming(shot, keyframes)}
            directed={
              Boolean(directionAt(job.direction, shot.text)) && !mergeAt(job.direction, shot)
            }
            wish={toMerge(shot) ? undefined : pendingWish(shot)}
            merging={toMerge(shot)}
            action={actionOf(shot)}
            onAction={(action) => act(shot, action)}
            onUnmerge={open ? () => unmerge(shot) : undefined}
            open={isOpen(shot)}
            onToggle={() => toggleScene(shot)}
            editing={editing === shot.index}
            editable={open}
            onEdit={() => setEditing(shot.index)}
            onCancel={() => setEditing(null)}
            onSave={(value) => save(shot, value)}
            picture={open ? reusedPicture(shot) : null}
            reuse={reuseOf(shot)}
            onWords={wordsJob && wordsAt === null ? () => openWords(shot) : undefined}
            wordsEditor={wordsEditorOf(shot)}
          />
        ))}
      </ol>
      {folded && (
        <Button
          variant="ghost-muted"
          size="xs"
          className="self-start"
          onClick={() => setShowAll(true)}
        >
          Xem cả {job.shots.length} cảnh
        </Button>
      )}
      {errorLine}
      <ImageViewer
        images={pictures.map((file) => ({
          url: pictureUrl(file),
          origin: () => viewedFrom.current,
        }))}
        index={viewing}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
    </div>
  );
}

function RewordedNote({ changed }: { changed: Reworded }) {
  const scenes =
    changed.scenes === "all"
      ? "Đã lên lại toàn bộ theo lời thoại mới"
      : changed.scenes.length
        ? `Đã cập nhật ${changed.scenes.length} cảnh theo lời thoại mới`
        : "";
  const dropped = changed.droppedWishes ? `Đã bỏ ${changed.droppedWishes} ý của bạn` : "";
  const text = [scenes, dropped].filter(Boolean).join(" · ");
  if (!text) return null;
  return <p className="text-xs text-muted-foreground">{text}</p>;
}

interface Speaker {
  name: string;
  character: Asset | null;
}

function SpeakerMark({ speaker, className }: { speaker: Speaker; className?: string }) {
  if (!speaker.name) return null;
  return (
    <span
      className={cn(
        "mr-1.5 inline-flex max-w-full items-baseline gap-1 text-xs whitespace-nowrap text-muted-foreground",
        className,
      )}
    >
      {speaker.character && (
        <AssetThumb
          asset={speaker.character}
          className={cn(thumbShape("character", "sm"), "size-5 self-center border-0")}
        />
      )}
      <span className="truncate">{speaker.name}</span>
    </span>
  );
}

function SpokenLine({ text, folded }: { text: string; folded: boolean }) {
  return (
    <>
      “
      {withOccurrenceKeys(spokenParts(text), (part) => part.text).map(
        ({ item: part, key }, i, all) => (
          <span
            key={key}
            className={cn(
              part.sound && "text-muted-foreground",
              part.sound && folded && "@max-2xl/brief:hidden",
            )}
          >
            {part.text}
            {i < all.length - 1 ? " " : ""}
          </span>
        ),
      )}
      ”
    </>
  );
}

function moveFocus(from: HTMLElement, step: 1 | -1) {
  const rows = [...(from.closest("ol")?.querySelectorAll<HTMLElement>("[data-scene-row]") ?? [])];
  rows[rows.indexOf(from) + step]?.focus();
}

function Scene({
  shot,
  seconds,
  reworded,
  speaker,
  framing,
  directed,
  wish,
  merging,
  action,
  onAction,
  onUnmerge,
  open,
  onToggle,
  editing,
  editable,
  onEdit,
  onCancel,
  onSave,
  picture,
  reuse,
  onWords,
  wordsEditor,
}: {
  shot: JobShot;
  seconds: number;
  reworded: boolean;
  speaker: Speaker;
  framing: string;
  directed: boolean;
  wish: string | undefined;
  merging: MergeSide | null;
  action: SceneAction | null;
  onAction: (action: SceneAction) => void;
  onUnmerge: (() => void) | undefined;
  open: boolean;
  onToggle: () => void;
  editing: boolean;
  editable: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (value: string) => void;
  picture: string | null;
  reuse: ReactNode;
  onWords?: () => void;
  wordsEditor?: ReactNode;
}) {
  const brief = wish ?? sceneBrief(shot);
  const seen = brief ?? <span className="text-muted-foreground/60">Chưa có mô tả</span>;
  const spoken = shot.text.trim().length > 0;
  const summary = merging ? MERGING_TEXT[merging] : brief;
  const marks = [
    { label: "Chuyển động", on: Boolean(sceneMoves(shot)), yours: false },
    { label: "Tiếng động", on: Boolean(shot.sound), yours: false },
    { label: "Theo ý bạn", on: directed, yours: true },
    { label: "Vừa sửa", on: reworded, yours: true },
  ].filter((mark) => mark.on);
  const cell = "my-2 ml-2.5";
  const shotMark = (
    <>
      {(directed || reworded) && (
        <PenLine
          className="size-3 text-muted-foreground"
          aria-label={marks
            .filter((mark) => mark.yours)
            .map((mark) => mark.label)
            .join(", ")}
        />
      )}
      <Badge>{framing}</Badge>
    </>
  );
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onToggle();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      moveFocus(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
    }
  };
  return (
    <li className="group/scene col-span-full grid grid-cols-subgrid border-t border-border first:border-t-0">
      {/* biome-ignore lint/a11y/useSemanticElements: a button would stop the line from being selected for copying */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        data-scene-row
        className={cn(
          "col-span-full grid cursor-pointer grid-cols-subgrid items-baseline rounded-md outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring",
          merging && "opacity-60",
        )}
        onClick={() => {
          if (!window.getSelection()?.toString()) onToggle();
        }}
        onKeyDown={onKeyDown}
      >
        <span className="col-start-1 my-2 ml-1 text-right text-xs text-muted-foreground tabular-nums">
          {shot.index + 1}
        </span>
        <p
          className={cn(
            cell,
            "col-start-2 text-sm leading-snug @max-[22rem]/brief:col-end-5 @max-[22rem]/brief:row-start-2 @max-[22rem]/brief:-mt-1",
            open ? "@2xl/brief:col-end-4" : spoken ? "line-clamp-2" : "truncate",
          )}
          data-selectable
        >
          {spoken ? (
            <>
              <SpeakerMark speaker={speaker} className="@max-[22rem]/brief:hidden" />
              <SpokenLine text={shot.text} folded={!open} />
            </>
          ) : (
            <span className="text-muted-foreground">{summary ?? seen}</span>
          )}
        </p>
        <span
          className={cn(
            cell,
            "col-start-2 col-end-[-1] hidden min-w-0 items-center gap-2 @max-[22rem]/brief:flex",
          )}
        >
          {spoken && <SpeakerMark speaker={speaker} className="min-w-0" />}
          <span className="ml-auto flex shrink-0 items-center gap-1">{shotMark}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {seconds} giây
          </span>
        </span>
        <p
          className={cn(
            cell,
            "col-start-3 hidden text-sm leading-snug text-muted-foreground",
            spoken && !open && "@2xl/brief:line-clamp-2",
          )}
          data-selectable
        >
          {summary}
        </p>
        <span
          className={cn(
            cell,
            "col-start-3 flex items-center gap-1 @max-[22rem]/brief:hidden @2xl/brief:col-start-4",
          )}
        >
          {shotMark}
        </span>
        <span
          className={cn(
            cell,
            "col-start-4 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums @max-[22rem]/brief:hidden @2xl/brief:col-start-5",
          )}
        >
          {seconds} giây
        </span>
        <span className="col-start-5 ml-2.5 self-center @max-[22rem]/brief:row-start-2 @2xl/brief:col-start-6">
          {picture && (
            <img
              src={picture}
              alt="Dùng lại"
              title="Dùng lại"
              loading="lazy"
              draggable={false}
              className="aspect-[9/16] h-8 rounded-sm border object-cover"
            />
          )}
        </span>
      </div>
      {open && (
        <div className="col-start-2 col-end-[-1] flex flex-col items-start gap-1.5 pb-3 pl-2.5">
          {marks.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {marks.map((mark) => (
                <Badge key={mark.label} variant={mark.yours ? "secondary" : "outline"}>
                  {mark.label}
                </Badge>
              ))}
            </div>
          )}
          {wordsEditor}
          {merging ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {MERGING_TEXT[merging]}
              {onUnmerge && (
                <Button variant="ghost-muted" size="xs" onClick={onUnmerge}>
                  Hoàn tác
                </Button>
              )}
            </p>
          ) : editing ? (
            <SceneEditor
              label={`Cảnh ${shot.index + 1}`}
              initial={brief ?? ""}
              onSave={onSave}
              onCancel={onCancel}
            />
          ) : editable ? (
            <button
              type="button"
              className="group/seen -mx-1.5 cursor-text rounded-md px-1.5 py-1 text-left text-sm leading-relaxed text-muted-foreground outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onEdit}
            >
              {seen}
              <Pencil
                className="ml-1.5 inline size-3 align-baseline text-muted-foreground/70 opacity-0 transition-opacity group-hover/seen:opacity-100 group-focus-visible/seen:opacity-100"
                aria-hidden
              />
            </button>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground" data-selectable>
              {seen}
            </p>
          )}
          {reuse}
          {(onWords || action) && (
            <div className="-ml-2 flex items-center gap-1">
              {onWords && (
                <Button variant="ghost-muted" size="xs" onClick={onWords}>
                  <PenLine />
                  Sửa lời thoại
                </Button>
              )}
              {action && <SceneActionButton action={action} onClick={() => onAction(action)} />}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

type ReusedFrame = JobFrame & { materialFile: string };

const hasMaterial = (frame: JobFrame | undefined): frame is ReusedFrame =>
  frame?.materialFile !== undefined;

function SceneReuse({
  picture,
  moving,
  onView,
  onFresh,
}: {
  picture: string | null;
  moving: boolean;
  onView: (from: HTMLElement) => void;
  onFresh: ((fresh: boolean) => void) | undefined;
}) {
  const reused = picture !== null;
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {picture && (
        <button
          type="button"
          aria-label="Xem ảnh"
          title="Xem ảnh"
          className="w-9 shrink-0 cursor-zoom-in overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(e) => onView(e.currentTarget)}
        >
          <img
            src={picture}
            alt=""
            loading="lazy"
            draggable={false}
            className="aspect-[9/16] w-full object-cover"
          />
        </button>
      )}
      <span>{reused ? (moving ? "Dùng lại cảnh động" : "Dùng lại") : "Tạo mới"}</span>
      {onFresh && (
        <Button
          variant="ghost-muted"
          size="xs"
          className="opacity-0 transition-opacity group-focus-within/scene:opacity-100 group-hover/scene:opacity-100 focus-visible:opacity-100"
          onClick={() => onFresh(reused)}
        >
          {reused ? "Tạo mới" : "Dùng lại"}
        </Button>
      )}
    </div>
  );
}

const MERGING_TEXT: Record<MergeSide, string> = {
  previous: "Sẽ gộp vào cảnh trước",
  next: "Sẽ gộp vào cảnh sau",
};

const ACTION_LABEL = {
  previous: "Gộp vào cảnh trước",
  next: "Gộp vào cảnh sau",
  remove: "Xóa cảnh và lời thoại",
} as const;

function SceneActionButton({ action, onClick }: { action: SceneAction; onClick: () => void }) {
  const label = ACTION_LABEL[action.kind === "merge" ? action.into : "remove"];
  return (
    <Button variant="ghost-muted" size="icon-xs" aria-label={label} title={label} onClick={onClick}>
      <Trash2 />
    </Button>
  );
}

function SceneEditor({
  label,
  initial,
  onSave,
  onCancel,
}: {
  label: string;
  initial: string;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    if (value === null) onCancel();
    else onSave(value);
  };
  return (
    <Textarea
      autoFocus
      rows={1}
      defaultValue={initial}
      aria-label={label}
      className="field-sizing-content -mx-1.5 w-[calc(100%+--spacing(3))] px-1.5 py-1 text-sm"
      onFocus={(e) => {
        const end = e.currentTarget.value.length;
        e.currentTarget.setSelectionRange(end, end);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

function StagingNote({ text }: { text: string }) {
  const { assets } = useWorkspace();
  const named = text.replace(
    /@([a-z0-9]+(?:-[a-z0-9]+)*)/g,
    (tag, handle: string) => assets.find((a) => a.handle === handle)?.name ?? tag,
  );
  const [whole, setWhole] = useState(false);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a button would stop the note from being selected for copying
    <div
      role="button"
      tabIndex={0}
      aria-expanded={whole}
      className={cn(
        "-mx-1 cursor-pointer rounded-sm px-1 text-xs leading-relaxed text-muted-foreground outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring",
        !whole && "line-clamp-2",
      )}
      data-selectable
      onClick={() => {
        if (!window.getSelection()?.toString()) setWhole(!whole);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        setWhole(!whole);
      }}
    >
      {named}
    </div>
  );
}
