import type { Script } from "@shared/ipc";
import { cleanWords, draftOf, scriptLineOf } from "@shared/line-words";
import { sceneMoves } from "@shared/scene";
import { type FrameUse, pictureState, scenesText, treatmentOf } from "@shared/staging-facts";
import { wordsChangeable } from "@shared/video-fix";
import type { JobFrame, JobShot, VideoJob } from "@shared/video-job";
import { useNavigate } from "@tanstack/react-router";
import { ImageIcon, MessageSquarePlus, Pencil, PenLine } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { api } from "@/lib/api";
import { mentionInChat } from "@/lib/board";
import { lineSavedNotice, showBoardNotice } from "@/lib/board-notice";
import { cn } from "@/lib/utils";
import { useWordsOnVideo } from "@/lib/words-on-video";
import { useWorkspace } from "@/lib/workspace";
import { LineEditor } from "../line-editor";
import { MERGING_TEXT, SceneEditor, SpokenLine, sceneActionLabel } from "../shot-brief";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type { SceneTools } from "./shared";
import { pictureOf } from "./shared";

function ChatAbout({
  sessionId,
  script,
  scenes,
}: {
  sessionId: string;
  script: Script;
  scenes: number[];
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => mentionInChat(sessionId, [script.id], `Cảnh ${scenesText(scenes)}: `)}
    >
      <MessageSquarePlus />
      Nhắc trong chat
    </Button>
  );
}

export function ManyScenes({
  sessionId,
  script,
  shots,
  tools,
}: {
  sessionId: string;
  script: Script;
  shots: JobShot[];
  tools: SceneTools;
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-4 px-6 py-5">
      <h3 className="font-medium">Cảnh {scenesText(shots.map((s) => s.index))}</h3>
      <ul className="flex flex-col gap-2 text-sm">
        {shots.map((shot) => (
          <li key={shot.index} className="grid grid-cols-[1.75rem_6rem_minmax(0,1fr)] gap-2">
            <span className="text-right text-xs leading-5 text-muted-foreground tabular-nums">
              {shot.index + 1}
            </span>
            <span>{treatmentOf(shot) ?? ""}</span>
            <span className="line-clamp-2" data-selectable>
              {tools.briefOf(shot) ?? tools.speakerOf(shot)}
            </span>
          </li>
        ))}
      </ul>
      <div>
        <ChatAbout sessionId={sessionId} script={script} scenes={shots.map((s) => s.index)} />
      </div>
    </div>
  );
}

export function SceneInspector({
  sessionId,
  script,
  shot,
  tools,
  use,
  onView,
  onScene,
}: {
  sessionId: string;
  script: Script;
  shot: JobShot;
  tools: SceneTools;
  use: FrameUse | undefined;
  onView: (frame: JobFrame, from: HTMLElement) => void;
  onScene: (index: number) => void;
}) {
  const navigate = useNavigate();
  const { job } = tools;
  const [editing, setEditing] = useState(false);
  const words = useWords(sessionId, script, job, shot, tools.run);
  const brief = tools.briefOf(shot);
  const merging = tools.toMerge(shot);
  const action = tools.actionOf(shot);
  const speaker = tools.speakerOf(shot);
  const spoken = shot.text.trim().length > 0;
  const marks = [
    { label: "Chuyển động", on: sceneMoves(shot), yours: false },
    { label: "Tiếng động", on: Boolean(shot.sound), yours: false },
    { label: "Theo ý bạn", on: tools.directed(shot), yours: true },
    { label: "Vừa sửa", on: tools.reworded(shot), yours: true },
  ].filter((mark) => mark.on);
  const seen = brief ?? <span className="text-muted-foreground">Chưa có mô tả</span>;
  const picture = use ? pictureOf(job, use.frame) : null;

  const pictureBlock = use && (
    <Block label="Ảnh">
      {picture && <ScenePicture url={picture} onView={(from) => onView(use.frame, from)} />}
      <PictureFacts shot={shot} use={use} tools={tools} onView={onView} onScene={onScene} />
    </Block>
  );

  return (
    <div className="@container flex max-w-5xl flex-col gap-5 px-6 py-5">
      <h3 className="flex flex-wrap items-baseline gap-x-2.5 text-sm">
        <span className="font-medium">Cảnh {shot.index + 1}</span>
        <span>{tools.framing(shot)}</span>
        {treatmentOf(shot) && <span>{treatmentOf(shot)}</span>}
        <span className="text-muted-foreground tabular-nums">{tools.seconds(shot)} giây</span>
      </h3>
      <div
        className={cn(
          "grid items-start gap-5",
          picture &&
            "@md:grid-cols-2 @md:grid-rows-[auto_1fr] @md:gap-x-6 @2xl:grid-cols-[19rem_minmax(0,1fr)] @2xl:grid-rows-[auto_auto_1fr]",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 max-w-2xl flex-col gap-5",
            picture && "@md:col-start-2 @md:row-start-1",
          )}
        >
          {spoken && (
            <Block label={tools.read(shot) ? "Lời dẫn" : "Lời thoại"}>
              <p className="text-sm leading-relaxed" data-selectable>
                {speaker && <span className="mr-1.5 text-muted-foreground">{speaker}</span>}
                <SpokenLine text={shot.text} />
              </p>
            </Block>
          )}
          {words.editor}
          <Block label="Mô tả cảnh">
            {merging ? (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                {MERGING_TEXT[merging]}
                {tools.open && (
                  <Button variant="ghost-muted" size="xs" onClick={() => tools.unmerge(shot)}>
                    Hoàn tác
                  </Button>
                )}
              </p>
            ) : editing ? (
              <SceneEditor
                label={`Cảnh ${shot.index + 1}`}
                initial={brief ?? ""}
                onSave={(value) => {
                  setEditing(false);
                  tools.saveBrief(shot, value);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : tools.open ? (
              <button
                type="button"
                className="group/seen -mx-1.5 -my-0.5 cursor-text rounded-md px-1.5 py-0.5 text-left text-sm leading-relaxed outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setEditing(true)}
              >
                {seen}
                <Pencil
                  className="-mr-4.5 ml-1.5 inline size-3 align-baseline text-muted-foreground opacity-0 transition-opacity group-hover/seen:opacity-100 group-focus-visible/seen:opacity-100"
                  aria-hidden
                />
              </button>
            ) : (
              <p className="text-sm leading-relaxed" data-selectable>
                {seen}
              </p>
            )}
          </Block>
          {!picture && pictureBlock}
          {marks.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {marks.map((mark) => (
                <Badge key={mark.label} variant={mark.yours ? "secondary" : "outline"}>
                  {mark.label}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div
          className={cn(
            "flex flex-col gap-2",
            picture &&
              "@md:col-span-2 @md:row-start-3 @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-2",
          )}
        >
          <div className="-ml-1 flex flex-wrap items-center gap-1.5">
            <ChatAbout sessionId={sessionId} script={script} scenes={[shot.index]} />
            {action && (
              <Button variant="ghost-muted" size="sm" onClick={() => tools.act(shot, action)}>
                {sceneActionLabel(action)}
              </Button>
            )}
            {words.open && (
              <Button variant="ghost-muted" size="sm" onClick={words.open}>
                <PenLine />
                Sửa lời thoại
              </Button>
            )}
            <Button
              variant="ghost-muted"
              size="sm"
              onClick={() =>
                void navigate({
                  to: "/sessions/$sessionId/scripts",
                  params: { sessionId },
                  search: { script: script.id },
                })
              }
            >
              <Pencil />
              Sửa kịch bản
            </Button>
          </div>
          {tools.error && <p className="text-xs text-destructive-foreground">{tools.error}</p>}
        </div>
        {picture && (
          <div className="w-full max-w-64 @md:col-start-1 @md:row-span-2 @md:row-start-1 @md:max-w-none @2xl:row-span-3">
            {pictureBlock}
          </div>
        )}
      </div>
    </div>
  );
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-xs leading-tight text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function useWords(
  sessionId: string,
  script: Script,
  job: VideoJob,
  shot: JobShot,
  run: SceneTools["run"],
): { open: (() => void) | null; editor: ReactNode } {
  const onVideo = useWordsOnVideo(sessionId);
  const [editing, setEditing] = useState(false);
  const typed = useRef("");
  const ids = { sessionId, scriptId: script.id };
  if (!wordsChangeable(job)) return { open: null, editor: null };
  const lineWords = () =>
    draftOf(job, shot.lineIndex)?.text ?? job.lines[shot.lineIndex]?.text ?? "";
  const toVideo = () => {
    setEditing(false);
    const text = cleanWords(typed.current);
    const current = cleanWords(job.lines[shot.lineIndex]?.text ?? "");
    if (text && text !== current) {
      void run(() => onVideo.draftAndOpen(script.id, shot.lineIndex, text));
    } else if (draftOf(job, shot.lineIndex)) {
      void run(() => api.invoke("video:draft-words", { ...ids, line: shot.lineIndex, text: "" }));
    }
  };
  const asNewVersion = () => {
    setEditing(false);
    const index = scriptLineOf(script.lines, shot.lineIndex);
    const was = index === null ? undefined : script.lines[index]?.text;
    const text = cleanWords(typed.current);
    if (index === null || was === undefined || !text || text === cleanWords(was)) return;
    void run(async () => {
      const saved = await api.invoke("board:edit-line", { ...ids, index, was, text });
      if (saved) showBoardNotice(sessionId, lineSavedNotice(saved, "Đã sửa lời thoại"));
    });
  };
  return {
    open: editing
      ? null
      : () => {
          typed.current = lineWords();
          setEditing(true);
        },
    editor: editing && (
      <LineEditor
        label={`Lời thoại câu ${shot.lineIndex + 1}`}
        initial={lineWords()}
        onChange={(text) => {
          typed.current = text;
        }}
        onSave={asNewVersion}
        onCancel={() => setEditing(false)}
        onVideo={toVideo}
      />
    ),
  };
}

function ScenePicture({ url, onView }: { url: string; onView: (from: HTMLElement) => void }) {
  return (
    <button
      type="button"
      aria-label="Xem ảnh"
      className="w-full cursor-zoom-in overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={(e) => onView(e.currentTarget)}
    >
      <img src={url} alt="" draggable={false} className="block h-auto w-full" />
    </button>
  );
}

function PictureFacts({
  shot,
  use,
  tools,
  onView,
  onScene,
}: {
  shot: JobShot;
  use: FrameUse;
  tools: SceneTools;
  onView: (frame: JobFrame, from: HTMLElement) => void;
  onScene: (index: number) => void;
}) {
  const others = use.scenes.filter((i) => i !== shot.index);
  return (
    <div className="flex flex-col items-start gap-2 text-xs text-muted-foreground">
      <ReuseChoice frame={use.frame} moving={Boolean(shot.materialClip)} tools={tools} />
      {others.length > 0 && (
        <span className="flex flex-wrap items-center gap-1">
          Dùng chung với cảnh
          {others.map((i) => (
            <Button
              key={i}
              variant="outline"
              size="xs"
              className="min-w-6 px-1.5 tabular-nums"
              onClick={() => onScene(i)}
            >
              {i + 1}
            </Button>
          ))}
        </span>
      )}
      {use.references.length > 0 && (
        <References job={tools.job} frames={use.references} onView={onView} />
      )}
    </div>
  );
}

function ReuseChoice({
  frame,
  moving,
  tools,
}: {
  frame: JobFrame;
  moving: boolean;
  tools: SceneTools;
}) {
  const state = pictureState(frame);
  const material = state !== "made" && Boolean(frame.materialFile);
  const reused = state === "reused";
  const label =
    state === "made"
      ? "Đã có ảnh"
      : reused
        ? moving
          ? "Dùng lại cảnh động"
          : "Dùng lại"
        : "Ảnh mới";
  return (
    <span className="flex items-center gap-2 text-sm text-foreground">
      {label}
      {material && tools.open && tools.editable && (
        <Button variant="outline" size="xs" onClick={() => tools.setFresh(frame, reused)}>
          {reused ? "Tạo mới" : "Dùng lại"}
        </Button>
      )}
    </span>
  );
}

const FRAME_KIND: Record<JobFrame["kind"], string> = {
  wide: "Toàn cảnh",
  character: "Nhân vật",
  detail: "Cận chi tiết",
  product: "Sản phẩm",
};

function References({
  job,
  frames,
  onView,
}: {
  job: VideoJob;
  frames: JobFrame[];
  onView: (frame: JobFrame, from: HTMLElement) => void;
}) {
  const { assets } = useWorkspace();
  const describe = (frame: JobFrame) =>
    [FRAME_KIND[frame.kind], assets.find((a) => a.id === frame.characterId)?.name]
      .filter(Boolean)
      .join(", ");
  return (
    <div className="flex flex-col gap-1.5">
      Ảnh tham chiếu
      <ul className="flex flex-wrap gap-3">
        {frames.map((frame) => (
          <li key={frame.id} className="flex w-32 flex-col gap-1.5">
            <Thumb url={pictureOf(job, frame)} onView={(from) => onView(frame, from)} />
            {describe(frame)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thumb({ url, onView }: { url: string | null; onView: (from: HTMLElement) => void }) {
  if (!url) {
    return (
      <span className="flex aspect-[9/16] w-full items-center justify-center rounded-lg border bg-muted">
        <ImageIcon className="size-5" aria-hidden />
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label="Xem ảnh"
      className="aspect-[9/16] w-full cursor-zoom-in overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={(e) => onView(e.currentTarget)}
    >
      <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
    </button>
  );
}
