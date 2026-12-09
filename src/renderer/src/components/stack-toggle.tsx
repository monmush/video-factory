import { Layers } from "lucide-react";
import { preferStackVersions } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export function StackToggle({ on }: { on: boolean }) {
  return (
    <div className="flex rounded-[var(--control-radius)] border p-0.5 @max-xl:hidden">
      <Button
        variant="ghost-muted"
        size="icon-xs"
        className={cn(
          "rounded-[calc(var(--control-radius)-2px)]",
          on && "bg-accent text-foreground",
        )}
        aria-label="Gộp các bản"
        title="Gộp các bản"
        aria-pressed={on}
        onClick={() => preferStackVersions(!on)}
      >
        <Layers />
      </Button>
    </div>
  );
}
