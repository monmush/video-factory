import type { Reworded } from "@shared/reworded";
import { spokenParts } from "@shared/scene";
import type { MergeSide, SceneAction } from "@shared/scene-actions";
import { type KeyboardEvent, useRef } from "react";
import { withOccurrenceKeys } from "@/lib/occurrence-keys";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";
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

export function rewordedText(changed: Reworded): string {
  const scenes =
    changed.scenes === "all"
      ? "Đã lên lại toàn bộ theo lời thoại mới"
      : changed.scenes.length
        ? `Đã cập nhật ${changed.scenes.length} cảnh theo lời thoại mới`
        : "";
  const dropped = changed.droppedWishes ? `Đã bỏ ${changed.droppedWishes} ý của bạn` : "";
  return [scenes, dropped].filter(Boolean).join(". ");
}

export function SpokenLine({ text }: { text: string }) {
  return (
    <>
      “
      {withOccurrenceKeys(spokenParts(text), (part) => part.text).map(
        ({ item: part, key }, i, all) => (
          <span key={key} className={cn(part.sound && "text-muted-foreground")}>
            {part.text}
            {i < all.length - 1 ? " " : ""}
          </span>
        ),
      )}
      ”
    </>
  );
}

export const MERGING_TEXT: Record<MergeSide, string> = {
  previous: "Sẽ gộp vào cảnh trước",
  next: "Sẽ gộp vào cảnh sau",
};

const ACTION_LABEL = {
  previous: "Gộp vào cảnh trước",
  next: "Gộp vào cảnh sau",
  remove: "Xóa cảnh và lời thoại",
} as const;

export const sceneActionLabel = (action: SceneAction) =>
  ACTION_LABEL[action.kind === "merge" ? action.into : "remove"];

export function SceneEditor({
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

export function useNamedNote(text: string): string {
  const { assets } = useWorkspace();
  return text.replace(
    /@([a-z0-9]+(?:-[a-z0-9]+)*)/g,
    (tag, handle: string) => assets.find((a) => a.handle === handle)?.name ?? tag,
  );
}
