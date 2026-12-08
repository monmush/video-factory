import { Trash2 } from "lucide-react";
import { useRef } from "react";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

export function LineEditor({
  label,
  initial,
  note,
  onChange,
  onSave,
  onCancel,
  onRemove,
  onVideo,
}: {
  label: string;
  initial: string;
  note?: string;
  onChange: (text: string) => void;
  onSave: (keyboard: boolean) => void;
  onCancel: () => void;
  onRemove?: () => void;
  onVideo?: (keyboard: boolean) => void;
}) {
  const done = useRef(false);
  const finishWith = (handler: () => void) => {
    if (done.current) return;
    done.current = true;
    handler();
  };
  const finish = (save: boolean, keyboard: boolean) =>
    finishWith(() => (save ? onSave(keyboard) : onCancel()));
  const enter = (keyboard: boolean) =>
    onVideo ? finishWith(() => onVideo(keyboard)) : finish(true, keyboard);
  return (
    <>
      <fieldset
        aria-label={label}
        className="-mx-1 flex min-w-0 items-start gap-1"
        onBlur={(e) => {
          if (!onVideo && !e.currentTarget.contains(e.relatedTarget)) finish(true, false);
        }}
      >
        <Textarea
          autoFocus
          rows={1}
          defaultValue={initial}
          aria-label={label}
          className="field-sizing-content min-h-0 flex-1 rounded-sm px-1 py-0 leading-relaxed"
          onFocus={(e) => {
            const end = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(end, end);
          }}
          onChange={(e) => onChange(e.currentTarget.value)}
          onContextMenu={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              enter(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              finish(false, true);
            }
          }}
        />
        {onRemove && (
          <Button
            variant="ghost-muted"
            size="icon-xs"
            className="-my-0.5"
            aria-label="Xóa lời thoại"
            title="Xóa lời thoại"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => finishWith(onRemove)}
          >
            <Trash2 />
          </Button>
        )}
      </fieldset>
      {onVideo ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Đã có video</span>
          <span className="flex-1" />
          <Button variant="ghost-muted" size="xs" onClick={() => finish(false, false)}>
            Hủy
          </Button>
          <Button variant="outline" size="xs" onClick={() => finish(true, false)}>
            Lưu thành bản mới
          </Button>
          <Button size="xs" onClick={() => enter(false)}>
            Sửa trên video
          </Button>
        </div>
      ) : (
        note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      )}
    </>
  );
}
