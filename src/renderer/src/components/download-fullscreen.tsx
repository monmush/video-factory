import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronLeft, ChevronRight, XIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export function DownloadFullscreen({
  label,
  position,
  total,
  onStep,
  onClose,
  returnFocus,
  player,
  footer,
}: {
  label: ReactNode;
  position: number;
  total: number;
  onStep: (step: 1 | -1) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | true;
  player: ReactNode;
  footer: ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          ref={popup}
          data-download-player
          initialFocus={popup}
          finalFocus={returnFocus}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden outline-none"
        >
          <div
            aria-hidden
            className="absolute inset-0 bg-background/88 backdrop-blur-2xl backdrop-saturate-150"
          />
          <header className="relative flex h-12 shrink-0 items-center gap-3 px-4 app-drag">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-sm font-medium">
              {label}
            </DialogPrimitive.Title>
            <span className="text-sm text-muted-foreground tabular-nums">
              {position}/{total}
            </span>
            <DialogPrimitive.Close
              aria-label="Đóng"
              className="app-no-drag"
              render={<Button size="icon" variant="ghost-muted" className="rounded-full" />}
            >
              <XIcon />
            </DialogPrimitive.Close>
          </header>

          <div className="relative flex min-h-0 flex-1 items-center justify-center px-18 app-no-drag">
            {player}
            <StepButton side="left" hidden={position <= 1} onClick={() => onStep(-1)} />
            <StepButton side="right" hidden={position >= total} onClick={() => onStep(1)} />
          </div>

          <div className="relative flex shrink-0 flex-col items-center gap-2 px-4 pt-4 pb-6 app-no-drag">
            {footer}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function StepButton({
  side,
  hidden,
  onClick,
}: {
  side: "left" | "right";
  hidden: boolean;
  onClick: () => void;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  const label = side === "left" ? "Video trước (←)" : "Video sau (→)";
  return (
    <Button
      size="icon"
      variant="outline"
      aria-label={label}
      title={label}
      disabled={hidden}
      onClick={onClick}
      className={cn(
        "absolute top-1/2 size-10 -translate-y-1/2 rounded-full bg-popover/90 backdrop-blur-md disabled:opacity-0",
        side === "left" ? "left-4" : "right-4",
      )}
    >
      <Icon className="size-5" />
    </Button>
  );
}
