import type { ClipRates } from "@shared/cost/clip-rates";
import { formatCost } from "@shared/credits";
import { mediaUrl } from "@shared/ipc";
import { cleanWords, draftOf, scenesText } from "@shared/line-words";
import { shotModelId } from "@shared/model-requests";
import {
  MODEL_KINDS,
  type ModelKind,
  modelName,
  unitPriceLabel,
  unitPriceRule,
} from "@shared/models";
import {
  asksForWishAndModel,
  failedVoiceAt,
  type RedoTarget,
  redoChange,
  redoKind,
  redoTargets,
} from "@shared/redo-targets";
import { lineBlocked } from "@shared/refused-words";
import { jobTempo } from "@shared/tempo";
import {
  applyFix,
  canFix,
  type FixChange,
  fixPriceUsd,
  fixScenes,
  retryPriceUsd,
  wordChanges,
  wordsChangeable,
} from "@shared/video-fix";
import {
  failedSegmentAt,
  frameFor,
  frameModelId,
  type JobShot,
  jobPhase,
  madeByProvider,
  modelsOf,
  speechChoice,
  type VideoJob,
} from "@shared/video-job";
import { MessageSquarePlus, RotateCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { mentionInChat } from "@/lib/board";
import { sceneRequestTaken, useSceneRequest } from "@/lib/scene-request";
import { cn } from "@/lib/utils";
import { useClipRates } from "@/lib/video-jobs";
import { PLAYER_FRAME, playAtTempo } from "@/lib/video-playback";
import { Facts } from "../facts";
import { ImageViewer, type ViewerImage } from "../image-viewer";
import { MODELS_LABEL, ModelChoiceRows, SUBMENU_POPUP } from "../models-chip";
import { Button } from "../ui/button";
import { ButtonPrice, HoldButton } from "../ui/hold-button";
import { Input } from "../ui/input";
import { Menu, MenuPopup, MenuRadioGroup, MenuTrigger } from "../ui/menu";
import { SettingChip } from "../ui/setting-chip";
import { Tabs, TabsList, TabsTab } from "../ui/tabs";
import { Textarea } from "../ui/textarea";
import { recutting } from "./progress";
import { segmentOfShot } from "./shot-models";
import { AssembleBar, ShotTile, stillsOf } from "./tiles";

const REDO_TARGET_LABEL: Record<RedoTarget, string> = {
  voice: "Giọng",
  clip: "Video",
  picture: "Hình ảnh",
};

const isRedoTarget = (value: unknown): value is RedoTarget =>
  typeof value === "string" && value in REDO_TARGET_LABEL;

function madeWith(job: VideoJob, shot: JobShot, kind: ModelKind): string {
  if (kind === "image") {
    const frame = frameFor(job, shot);
    return frame ? frameModelId(job, frame) : modelsOf(job).image;
  }
  if (kind === "speech") {
    const segment = segmentOfShot(job, shot);
    return segment ? (segment.model ?? speechChoice(job, segment)) : modelsOf(job).speech;
  }
  return shotModelId(job, shot);
}

const failedAt = (job: VideoJob, shot: JobShot) =>
  shot.state === "failed" || Boolean(failedSegmentAt(job, shot.index));

const retriedByAModel = (job: VideoJob, shot: JobShot) =>
  !failedVoiceAt(job, shot.index) &&
  (Boolean(failedSegmentAt(job, shot.index)) || madeByProvider(shot));

const retriesAReading = (job: VideoJob, shot: JobShot) => Boolean(failedVoiceAt(job, shot.index));

function priceOf(job: VideoJob, change: FixChange, rates: ClipRates): number | null {
  try {
    return fixPriceUsd(job, [change], new Date().toISOString(), rates);
  } catch {
    return null;
  }
}

function redoableShots(job: VideoJob, rates: ClipRates): ReadonlySet<number> {
  if (!canFix(job)) return new Set();
  const priced = job.shots.filter((shot) =>
    redoTargets(job, shot).some(
      (target) => priceOf(job, redoChange(job, shot, target), rates) !== null,
    ),
  );
  return new Set(priced.map((shot) => shot.index));
}

export function JobBody({
  job,
  number,
  run,
  playhead,
}: {
  job: VideoJob;
  number: number;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  playhead: { current: number };
}) {
  const phase = jobPhase(job);
  const [picked, setPicked] = useState<number | null>(null);
  const [preview, setPreview] = useState<WordsPreview | null>(null);
  const [offered, setOffered] = useState<{ words: string; at: number } | null>(null);
  const sceneRequest = useSceneRequest(job.scriptId);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sceneRequest) return;
    sceneRequestTaken(sceneRequest);
    const scene = sceneToOpen(job, sceneRequest.line);
    if (scene === undefined) return;
    const { words } = sceneRequest;
    setOffered((o) => (words ? { words, at: (o?.at ?? 0) + 1 } : null));
    setPicked(scene);
    requestAnimationFrame(() => body.current?.scrollIntoView({ block: "center" }));
  }, [sceneRequest, job]);
  const url = (file: string) => mediaUrl.video(job.sessionId, job.scriptId, file);
  const rates = useClipRates();
  const redoable = useMemo(() => redoableShots(job, rates), [job, rates]);
  const pickable = (shot: JobShot) => failedAt(job, shot) || redoable.has(shot.index);
  const pickedShot = picked !== null ? job.shots[picked] : undefined;
  const selected = pickedShot && pickable(pickedShot) ? pickedShot : null;
  const thumbs = useRef(new Map<number, HTMLElement>());
  const [viewing, setViewing] = useState<{ at: number; from: number } | null>(null);
  const stills = stillsOf(job);
  const viewerImages: ViewerImage[] = stills.map((still) => ({
    url: url(still.file),
    label: `Cảnh ${still.shots.map((i) => i + 1).join(", ")}`,
    ...(still.model ? { note: still.model } : {}),
    origin: () => {
      const from = viewing && still.shots.includes(viewing.from) ? viewing.from : still.shots[0];
      return from === undefined ? null : (thumbs.current.get(from) ?? null);
    },
  }));
  const view = (shot: number) => {
    const at = stills.findIndex((still) => still.shots.includes(shot));
    if (at >= 0) setViewing({ at, from: shot });
  };
  const tiles = job.shots.map((shot) => (
    <ShotTile
      key={shot.index}
      job={job}
      shot={shot}
      selected={selected?.index === shot.index}
      again={preview?.scenes.includes(shot.index)}
      words={preview?.texts[shot.index]}
      onPick={
        pickable(shot) ? () => setPicked((p) => (p === shot.index ? null : shot.index)) : undefined
      }
      onView={() => view(shot.index)}
      thumbRef={(el) => {
        if (el) thumbs.current.set(shot.index, el);
        else thumbs.current.delete(shot.index);
      }}
    />
  ));
  const viewer = (
    <ImageViewer
      images={viewerImages}
      index={viewing?.at ?? null}
      onIndexChange={(at) => setViewing((v) => v && { ...v, at })}
      onClose={() => setViewing(null)}
    />
  );

  const bar = selected && (
    <RedoBar
      key={`${selected.index}:${offered?.at ?? 0}`}
      job={job}
      shot={selected}
      offered={offered?.words}
      number={number}
      run={run}
      onClose={() => setPicked(null)}
      onPreview={setPreview}
    />
  );
  const assembling = recutting(job) || (phase === "assemble" && job.status === "running");

  const previousVideoWhileFixRuns = job.status !== "done" ? job.previous?.final : undefined;
  const playable = job.final ?? previousVideoWhileFixRuns;
  const tempo = jobTempo(job);
  if (playable) {
    return (
      <div
        ref={body}
        className="mt-3.5 grid grid-cols-[minmax(0,320px)_1fr] items-start gap-4 max-md:grid-cols-1"
      >
        {/* biome-ignore lint/a11y/useMediaCaption: subtitles are burned into the video */}
        <video
          key={playable}
          ref={(video) => {
            if (video) playAtTempo(video, tempo);
          }}
          src={url(playable)}
          onLoadedMetadata={(e) => {
            playAtTempo(e.currentTarget, tempo);
            if (playhead.current < e.currentTarget.duration) {
              e.currentTarget.currentTime = playhead.current;
            }
          }}
          onTimeUpdate={(e) => {
            playhead.current = e.currentTarget.currentTime;
          }}
          controls
          playsInline
          preload="metadata"
          className={cn(PLAYER_FRAME, "w-full")}
        />
        <div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">{tiles}</div>
          {bar}
          {assembling && <AssembleBar job={job} />}
        </div>
        {viewer}
      </div>
    );
  }
  return (
    <>
      <div
        className={cn(
          "mt-3.5 grid gap-2",
          job.status === "review"
            ? "grid-cols-[repeat(auto-fill,minmax(132px,1fr))]"
            : "grid-cols-[repeat(auto-fill,minmax(96px,1fr))]",
        )}
      >
        {tiles}
      </div>
      {bar}
      {assembling && <AssembleBar job={job} />}
      {viewer}
    </>
  );
}

interface WordsPreview {
  scenes: number[];
  texts: Record<number, string>;
}

const nowIso = () => new Date().toISOString();

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function fixAttempt(
  job: VideoJob,
  changes: FixChange[],
  rates: ClipRates,
): { usd: number } | { error: string } {
  try {
    return { usd: fixPriceUsd(job, changes, nowIso(), rates) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function previewOf(job: VideoJob, changes: FixChange[]): WordsPreview | null {
  try {
    const fixed = applyFix(job, changes, nowIso());
    const texts: Record<number, string> = {};
    for (const s of fixed.shots) {
      if (s.text !== job.shots[s.index]?.text) texts[s.index] = s.text;
    }
    return { scenes: fixScenes(job, changes, nowIso()), texts };
  } catch {
    return null;
  }
}

const lineSpeaks = (job: VideoJob, line: number) =>
  (job.segments ?? []).some((g) => g.line === line && g.state === "done");

export function sceneToOpen(job: VideoJob, line: number): number | undefined {
  const own = job.shots.filter((s) => s.lineIndex === line);
  const draft = draftOf(job, line);
  const scenes = draft ? (previewOf(job, wordChanges(job, line, draft.text))?.scenes ?? []) : [];
  const speaking = scenes.find((i) => job.shots[i]?.speech);
  return speaking ?? scenes[0] ?? (own.find((s) => s.speech) ?? own[0])?.index;
}

function useDraftSaving(job: VideoJob, line: number, words: string, on: boolean) {
  const { sessionId, scriptId } = job;
  const saved = draftOf(job, line)?.text ?? job.lines[line]?.text ?? "";
  const pending = useRef<string | null>(null);
  const save = useRef((text: string) =>
    api.invoke("video:draft-words", { sessionId, scriptId, line, text }).catch(() => undefined),
  );
  useEffect(() => {
    if (!on || cleanWords(words) === cleanWords(saved)) {
      pending.current = null;
      return;
    }
    pending.current = words;
    const timer = setTimeout(() => {
      pending.current = null;
      void save.current(words);
    }, 500);
    return () => clearTimeout(timer);
  }, [on, words, saved]);
  useEffect(
    () => () => {
      if (pending.current !== null) void save.current(pending.current);
    },
    [],
  );
}

function RedoBar({
  job,
  shot,
  number,
  run,
  onClose,
  onPreview,
  offered,
}: {
  job: VideoJob;
  shot: JobShot;
  number: number;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
  onPreview: (preview: WordsPreview | null) => void;
  offered?: string;
}) {
  const [note, setNote] = useState("");
  const rates = useClipRates();
  const failedSegment = failedSegmentAt(job, shot.index);
  const blocked = Boolean(failedSegment && lineBlocked(failedSegment));
  const retry = failedAt(job, shot) && !blocked;
  const reading = retry && retriesAReading(job, shot);
  const targets = retry || blocked ? (["clip"] as RedoTarget[]) : redoTargets(job, shot);
  const [target, setTarget] = useState<RedoTarget>(targets[0] ?? "clip");
  const kind = (retry || blocked) && failedSegment ? "speech" : redoKind(shot, target);
  const asksWish = retry ? !reading : !blocked && asksForWishAndModel(target);
  const choosesModel = retry ? retriedByAModel(job, shot) : !blocked && asksForWishAndModel(target);
  const [model, setModel] = useState<string>(() => madeWith(job, shot, kind));
  const line = shot.lineIndex;
  const asksWords = blocked || (!retry && wordsChangeable(job) && lineSpeaks(job, line));
  const current = job.lines[line]?.text ?? "";
  const [words, setWords] = useState(() => offered ?? draftOf(job, line)?.text ?? current);
  const wordsChanged = asksWords && cleanWords(words) !== cleanWords(current);
  useDraftSaving(job, line, words, asksWords);
  const wordsField = useRef<HTMLTextAreaElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => (wordsField.current ?? field.current)?.focus(), []);
  const ids = { sessionId: job.sessionId, scriptId: job.scriptId };
  const typed = asksWish ? note.trim() : "";
  const changesWith = (id?: string): FixChange[] => {
    if (blocked) return wordChanges(job, line, words);
    if (!wordsChanged) return [redoChange(job, shot, target, typed, id)];
    if (target === "picture") {
      return [...wordChanges(job, line, words), redoChange(job, shot, target, typed, id)];
    }
    return wordChanges(job, line, words, {
      ...(typed ? { note: typed } : {}),
      ...(id && kind === "speech" ? { model: id } : {}),
    });
  };
  const priceWith = (id?: string): number | null => {
    if (retry) {
      return retriedByAModel(job, shot) || reading
        ? retryPriceUsd(job, shot.index, rates, typed, id)
        : null;
    }
    const attempt = fixAttempt(job, changesWith(id), rates);
    return "usd" in attempt ? attempt.usd : null;
  };
  const chosenId = choosesModel ? model : undefined;
  const price = choosesModel ? priceWith(model) : reading || !retry ? priceWith() : null;
  const attempt = wordsChanged ? fixAttempt(job, changesWith(chosenId), rates) : null;
  const problem = attempt && "error" in attempt ? attempt.error : null;
  const preview = wordsChanged && !problem ? previewOf(job, changesWith(chosenId)) : null;
  const previewKey = JSON.stringify(preview);
  const latestPreview = useRef(preview);
  latestPreview.current = preview;
  useEffect(() => {
    onPreview(previewKey === "null" ? null : latestPreview.current);
  }, [previewKey, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);
  const pickTarget = (next: RedoTarget) => {
    setTarget(next);
    setModel(madeWith(job, shot, redoKind(shot, next)));
  };
  const send = () =>
    run(async () => {
      const chosen = choosesModel ? { model } : {};
      if (retry) {
        await api.invoke("video:retry-shot", {
          ...ids,
          shot: shot.index,
          ...(typed ? { note: typed } : {}),
          ...chosen,
        });
      } else {
        await api.invoke("video:fix", { ...ids, changes: changesWith(model) });
      }
      onClose();
    });
  const choices = MODEL_KINDS.find((k) => k.kind === kind)?.models ?? [];
  return (
    <fieldset
      aria-label={`Video #${number}, cảnh ${shot.index + 1}`}
      className="sticky bottom-2 z-10 mt-2.5 flex w-fit max-w-full min-w-0 flex-col gap-1.5 rounded-lg border bg-popover p-1.5 shadow-sm"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onClose();
      }}
    >
      {asksWords && (
        <Textarea
          ref={wordsField}
          rows={1}
          value={words}
          onChange={(e) => setWords(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          className="field-sizing-content min-h-0 w-[min(28rem,80vw)] max-w-full text-sm"
          aria-label={`Lời thoại câu ${line + 1}`}
          title="Lời thoại"
        />
      )}
      {asksWish && (
        <Input
          ref={field}
          size="sm"
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder="Muốn đổi gì? (không bắt buộc)"
          aria-label={`Cảnh ${shot.index + 1}: muốn đổi gì`}
        />
      )}
      {((!retry && !blocked) || choosesModel) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {!retry && !blocked && (
            <div className="flex items-center gap-1.5 pl-1">
              <span className="text-xs whitespace-nowrap text-muted-foreground">Làm lại</span>
              <Tabs
                value={target}
                onValueChange={(next) => {
                  if (isRedoTarget(next)) pickTarget(next);
                }}
              >
                <TabsList aria-label="Làm lại phần nào">
                  {targets.map((t) => (
                    <TabsTab key={t} value={t}>
                      {REDO_TARGET_LABEL[t]}
                    </TabsTab>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          )}
          {choosesModel && (
            <Menu>
              <MenuTrigger
                render={<SettingChip label={MODELS_LABEL} value={modelName(kind, model)} />}
              />
              <MenuPopup align="start" className={SUBMENU_POPUP}>
                <MenuRadioGroup value={model} onValueChange={(id) => setModel(String(id))}>
                  <ModelChoiceRows
                    choices={choices}
                    price={(id) => unitPriceLabel(kind, id, rates)}
                    priceRule={(id) => unitPriceRule(kind, id, rates)}
                  />
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pl-1">
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          <Facts
            parts={[
              `Video #${number}`,
              preview ? capitalized(scenesText(preview.scenes)) : `Cảnh ${shot.index + 1}`,
            ]}
          />
        </span>
        {problem ? (
          <span className="text-xs text-destructive-foreground">{problem}</span>
        ) : blocked && !wordsChanged ? (
          <span className="text-xs text-muted-foreground">Đổi lời để tạo tiếp</span>
        ) : (
          (retry || price !== null) && (
            <HoldButton size="xs" tone="outline" onHold={send}>
              <RotateCw />
              {retry ? "Giữ để thử lại" : blocked ? "Giữ để tạo tiếp" : "Giữ để làm lại"}
              {price !== null && <ButtonPrice>~{formatCost(price)}</ButtonPrice>}
            </HoldButton>
          )
        )}
        <Button
          variant="ghost-muted"
          size="xs"
          onClick={() =>
            mentionInChat(
              job.sessionId,
              [job.scriptId],
              `Video #${number}, cảnh ${shot.index + 1}: `,
            )
          }
        >
          <MessageSquarePlus />
          Nhắc trong chat
        </Button>
      </div>
    </fieldset>
  );
}
