import { formatSeconds } from "@shared/board";
import { editsInPlace } from "@shared/edit-in-place";
import type { Script } from "@shared/ipc";
import { cleanWords, draftOf, videoLineOf } from "@shared/line-words";
import { estimateSeconds, scriptTargetSec } from "@shared/pace";
import { stackOf } from "@shared/versions";
import { wordsChangeable } from "@shared/video-fix";
import {
  Copy,
  CopyPlus,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  RotateCw,
  Trash2,
  WandSparkles,
} from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import { useStacks } from "@/lib/board";
import { useLiveWriting } from "@/lib/chat";
import { withOccurrenceKeys } from "@/lib/occurrence-keys";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useWordsOnVideo } from "@/lib/words-on-video";
import { useWorkspace } from "@/lib/workspace";
import { agentWork } from "@/lib/wow-mode";
import { LineEditor } from "../line-editor";
import { ProductPicker } from "../product-picker";
import { ScriptsToolbar } from "../scripts-toolbar";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { OpenedHeader } from "../video-parts";
import { type ListPlace, VersionControl } from "../video-table";
import { Bars, ChangeMark, OverBudgetPrice, RefMark, ShortenBadge, WorkBadge } from "./badges";
import { ContextCardMenu, ScriptMenu } from "./menus";
import { lengthOf } from "./table";
import type { CardActions, LineEdit, SavingLine, SharedProps } from "./types";

export function ScriptCard({
  script,
  number,
  place,
  ...shared
}: SharedProps & {
  script: Script;
  number: number;
  place: ListPlace;
}) {
  const { refs, actions, customiseId, clearCustomise } = shared;
  const job = shared.jobOf(script.id);
  const isSent = job !== undefined;
  const assets = useWorkspace().assets;
  const [prompting, setPrompting] = useState(false);
  useEffect(() => {
    if (customiseId !== script.id) return;
    setPrompting(true);
    clearCustomise();
  }, [customiseId, script.id, clearCustomise]);
  const [editing, setEditing] = useState<LineEdit | null>(null);
  const [saving, setSaving] = useState<SavingLine | null>(null);
  const [removing, setRemoving] = useState(false);
  const [seenAt, setSeenAt] = useState(script.updatedAt);
  const [revealAt, setRevealAt] = useState<string | null>(null);
  if (script.updatedAt !== seenAt) {
    setSeenAt(script.updatedAt);
    setRevealAt(saving || removing ? null : script.updatedAt);
  }
  const savedOnBoard =
    saving && (script.updatedAt !== saving.at || script.lines[saving.index]?.text !== saving.was);
  if (saving?.sent && savedOnBoard) setSaving(null);
  const reveal = revealAt !== null;
  const latestLines = useRef(script.lines);
  useEffect(() => {
    latestLines.current = script.lines;
  });
  const refocusLine = useRef<number | null>(null);

  const liveWriting = useLiveWriting(script.id);
  const writing = script.status === "writing" || liveWriting;
  const isRef = refs.includes(script.id);
  const { stacks } = useStacks(shared.sessionId);
  const writingSibling = stackOf(stacks, script.id)?.members.some(
    (member) => member.id !== script.id && member.status === "writing",
  );
  const inPlace = editsInPlace(isSent, job);
  const lineEditable = script.status === "ready" && !liveWriting && !script.changing;
  const shownLines = script.lines.map((line, i) =>
    editing?.index === i && lineEditable
      ? { ...line, text: editing.text }
      : saving?.inPlace && !savedOnBoard && saving.index === i
        ? { ...line, text: saving.text }
        : line,
  );
  const seconds = estimateSeconds(shownLines, scriptTargetSec(script, shared.seriesTargetSec));
  const words = useWordsOnVideo(shared.sessionId);
  const { error: videoError, run: runOnVideo } = useAction();
  const finishedJob = job && !inPlace && wordsChangeable(job) ? job : null;
  const videoLine = (index: number) => (finishedJob ? videoLineOf(script.lines, index) : null);
  const draftAt = (index: number) => {
    const line = videoLine(index);
    return finishedJob && line !== null ? draftOf(finishedJob, line) : undefined;
  };
  const openLine = (index: number) => {
    const was = script.lines[index]?.text;
    if (was === undefined) return;
    setRevealAt(null);
    setEditing({ index, was, text: draftAt(index)?.text ?? was });
  };
  const editOnVideo = (keyboard: boolean) => {
    const edit = editing;
    closeLine(keyboard);
    const line = edit ? videoLine(edit.index) : null;
    if (!edit || line === null) return;
    const text = cleanWords(edit.text);
    if (text && text !== cleanWords(edit.was)) {
      void runOnVideo(() => words.draftAndOpen(script.id, line, text));
    } else if (draftAt(edit.index)) {
      void runOnVideo(() =>
        api.invoke("video:draft-words", {
          sessionId: shared.sessionId,
          scriptId: script.id,
          line,
          text: "",
        }),
      );
    }
  };
  const closeLine = (keyboard: boolean) => {
    if (keyboard && editing) refocusLine.current = editing.index;
    setEditing(null);
  };
  const saveLine = async (keyboard: boolean) => {
    const edit = editing;
    closeLine(keyboard);
    if (!edit) return;
    const text = edit.text.replace(/\s+/g, " ").trim();
    if (!text || text === edit.was) return;
    const at = script.updatedAt;
    setSaving({ ...edit, text, at, inPlace, sent: false });
    const saved = await actions.editLine(script.id, { index: edit.index, was: edit.was, text });
    if (saved && saved !== "failed" && !saved.copied) {
      setSaving((current) => current && { ...current, inPlace: true, sent: true });
      return;
    }
    setSaving(null);
    if (saved !== "failed") return;
    const now = latestLines.current[edit.index]?.text;
    if (now !== undefined) setEditing({ index: edit.index, was: now, text: edit.text });
  };
  const removeLine = async () => {
    const edit = editing;
    closeLine(false);
    if (!edit) return;
    setRemoving(true);
    const removed = await actions.removeLine(script.id, { index: edit.index, was: edit.was });
    setRemoving(false);
    if (removed) return;
    const now = latestLines.current[edit.index]?.text;
    if (now !== undefined) setEditing({ index: edit.index, was: now, text: edit.text });
  };
  const undo = script.changeUndo;
  const earlier =
    undo && !undo.copy
      ? undo.lines
      : undo?.copy && script.brief.kind === "copy"
        ? shared.sourceOf(script.brief.sourceId)?.lines
        : undefined;
  const rewrote = (i: number) =>
    Boolean(
      earlier &&
        earlier.length === script.lines.length &&
        earlier[i]?.text !== script.lines[i]?.text,
    );
  const speaker = (line: Script["lines"][number]) =>
    assets.find((a) => a.id === line.characterId)?.name ?? line.speaker;

  return (
    <ContextCardMenu script={script} shared={shared}>
      <article
        data-reader={script.id}
        {...agentWork(`script:${script.id}`, writing && "Đang viết lời thoại", "writer")}
        className="group relative flex min-h-full flex-col"
        {...shared.dragProps(script, number)}
      >
        <OpenedHeader
          sessionId={shared.sessionId}
          script={script}
          number={number}
          place={place}
          current="scripts"
          previousLabel="Kịch bản trước"
          nextLabel="Kịch bản sau"
          marks={
            <span className="flex shrink-0 items-center gap-1.5 self-center text-xs text-muted-foreground">
              <VersionControl
                sessionId={shared.sessionId}
                script={script}
                keyOf={(member) => lengthOf(member, shared.seriesTargetSec)}
                onPick={(member) => place.show(member.id)}
              />
              <ChangeMark mark={script.mark} />
              {isRef && <RefMark />}
              {script.pinned && <Pin className="size-3 shrink-0" aria-label="Đã ghim" />}
            </span>
          }
          menu={<ScriptMenu script={script} shared={shared} />}
        >
          {writingSibling && <WorkBadge text="Đang viết bản mới" />}
          <OverBudgetPrice usd={shared.overBudgetUsd(script.id)} />
          {(script.changing === "length" || script.notShortened) && (
            <ShortenBadge failed={!script.changing} />
          )}
          <ScriptsToolbar sessionId={shared.sessionId} only={script.id} />
        </OpenedHeader>
        <div className="flex flex-1 flex-col px-6 pt-1 pb-8">
          {script.lines.length > 0 ? (
            <div className="relative mt-3">
              <dl
                key={revealAt ?? "quiet"}
                className={cn(
                  "grid cursor-text grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 leading-relaxed transition-opacity",
                  writing && "opacity-45",
                )}
                data-selectable
              >
                {withOccurrenceKeys(shownLines, (line) => line.text).map(
                  ({ item: line, key }, i) => {
                    const style: CSSProperties | undefined = reveal
                      ? { animationDelay: `${i * 70}ms` }
                      : undefined;
                    return (
                      <Fragment key={editing?.index === i ? `editing-${i}` : key}>
                        <dt
                          className={cn("text-muted-foreground", reveal && "line-in")}
                          style={style}
                        >
                          {speaker(line)}
                        </dt>
                        <dd className={cn(reveal && "line-in")} style={style}>
                          {editing?.index === i && lineEditable ? (
                            <LineEditor
                              label={`Lời thoại ${i + 1}`}
                              initial={editing.text}
                              note={
                                inPlace
                                  ? undefined
                                  : "Đã có video nên thay đổi lưu thành bản mới. Video cũ giữ nguyên."
                              }
                              onChange={(text) =>
                                setEditing((current) => current && { ...current, text })
                              }
                              onSave={(keyboard) => void saveLine(keyboard)}
                              onCancel={() => closeLine(true)}
                              onRemove={
                                script.lines.length > 1 ? () => void removeLine() : undefined
                              }
                              onVideo={videoLine(i) !== null ? editOnVideo : undefined}
                            />
                          ) : (
                            <>
                              <LineText
                                text={line.text}
                                highlighted={rewrote(i)}
                                editable={lineEditable && !saving && !removing && !editing}
                                focusOnMount={refocusLine}
                                index={i}
                                onOpen={() => openLine(i)}
                              />
                              {draftAt(i) && (
                                <Button
                                  variant="ghost-muted"
                                  size="xs"
                                  className="-ml-1.5"
                                  onClick={() => words.openScene(script.id, videoLine(i) as number)}
                                >
                                  Chờ làm lại
                                </Button>
                              )}
                            </>
                          )}
                        </dd>
                      </Fragment>
                    );
                  },
                )}
              </dl>
              {writing && (
                <div className="shimmer pointer-events-none absolute inset-0 rounded-md" />
              )}
              {videoError && (
                <p className="mt-2 text-xs text-destructive-foreground">{videoError}</p>
              )}
            </div>
          ) : writing ? (
            <Bars className="mt-4" />
          ) : (
            <div className="mt-3 flex items-center gap-2 text-muted-foreground">
              Chưa viết được.
              <Button variant="outline" size="xs" onClick={() => actions.retry(script.id)}>
                <RotateCw />
                Thử lại
              </Button>
            </div>
          )}

          <footer className="mt-auto flex min-h-7 items-end gap-2 pt-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              {(script.lines.length > 0 || script.changing) && (
                <ProductPicker
                  script={script}
                  seriesProductIds={shared.seriesProductIds}
                  disabled={script.status !== "ready"}
                  onPick={(productId) => actions.setProduct(script.id, productId)}
                />
              )}
              {seconds > 0 && (
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {formatSeconds(seconds)}
                </span>
              )}
            </div>
            <div
              className={cn(
                "flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
                prompting && "opacity-100",
              )}
            >
              {isSent && (
                <IconAction label="Sửa" onClick={() => actions.edit(script.id)}>
                  <Pencil />
                </IconAction>
              )}
              {script.status === "ready" && (
                <>
                  <IconAction label="Nhân bản" onClick={() => actions.duplicate([script.id])}>
                    <Copy />
                  </IconAction>
                  <IconAction label="Tạo biến thể" onClick={() => actions.variant(script.id)}>
                    <CopyPlus />
                  </IconAction>
                  <IconAction
                    label="Tùy chỉnh"
                    pressed={prompting}
                    onClick={() => setPrompting(!prompting)}
                  >
                    <WandSparkles />
                  </IconAction>
                </>
              )}
              <RefAction script={script} isRef={isRef} actions={actions} />
              <PinAction script={script} actions={actions} />
              <IconAction label="Xóa" onClick={() => actions.remove(script.id)}>
                <Trash2 />
              </IconAction>
            </div>
          </footer>

          {prompting && (
            <VariantForm
              onSubmit={(direction) => {
                actions.variant(script.id, direction);
                setPrompting(false);
              }}
              onCancel={() => setPrompting(false)}
            />
          )}
        </div>
      </article>
    </ContextCardMenu>
  );
}

function VariantForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (direction: string) => void;
  onCancel: () => void;
}) {
  const [direction, setDirection] = useState("");
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(direction);
      }}
    >
      <Input
        autoFocus
        size="sm"
        value={direction}
        placeholder="Bản mới khác bản này thế nào?"
        aria-label="Hướng của biến thể"
        onChange={(e) => setDirection(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <Button type="submit" variant="outline" size="sm">
        Tạo
      </Button>
    </form>
  );
}

function IconAction({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost-muted"
      size="icon-sm"
      className="relative"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      data-pressed={pressed || undefined}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function RefAction({
  script,
  isRef,
  actions,
}: {
  script: Script;
  isRef: boolean;
  actions: CardActions;
}) {
  return (
    <IconAction
      label={isRef ? "Bỏ nhắc trong chat" : "Nhắc trong chat"}
      pressed={isRef}
      onClick={() => actions.toggleRef(script.id)}
    >
      {isRef ? <MessageSquare /> : <MessageSquarePlus />}
    </IconAction>
  );
}

function PinAction({ script, actions }: { script: Script; actions: CardActions }) {
  return (
    <IconAction
      label={script.pinned ? "Bỏ ghim" : "Ghim"}
      onClick={() => actions.pin(script.id, !script.pinned)}
    >
      {script.pinned ? <PinOff /> : <Pin />}
    </IconAction>
  );
}

function LineText({
  text,
  highlighted,
  editable,
  index,
  focusOnMount,
  onOpen,
}: {
  text: string;
  highlighted: boolean;
  editable: boolean;
  index: number;
  focusOnMount: RefObject<number | null>;
  onOpen: () => void;
}) {
  if (!editable) {
    return (
      <span className={cn(highlighted && "-mx-1 block rounded-sm bg-accent px-1")}>{text}</span>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a button would stop the line from being selected for copying
    <span
      role="button"
      tabIndex={0}
      ref={(el) => {
        if (el && focusOnMount.current === index) {
          focusOnMount.current = null;
          el.focus();
        }
      }}
      className={cn(
        "group/line -mx-1 block cursor-text rounded-sm px-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        highlighted ? "bg-accent" : "hover:bg-accent/40",
      )}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (window.getSelection()?.toString()) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        onOpen();
      }}
    >
      {text}
      <Pencil
        className="ml-1.5 inline size-3 align-baseline text-muted-foreground/70 opacity-0 transition-opacity group-hover/line:opacity-100 group-focus-visible/line:opacity-100"
        aria-hidden
      />
    </span>
  );
}
