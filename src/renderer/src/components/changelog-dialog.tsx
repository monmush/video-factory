import { newestReleaseDate, nextBuildChanges, releasesNewestFirst } from "@shared/changelog";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogHeader, DialogPopup, DialogTitle } from "./ui/dialog";

const SEEN_KEY = "hyan:changelog-seen";

function readSeenDate(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function useUnseenChanges() {
  const [seenDate, setSeenDate] = useState(readSeenDate);
  const markSeen = useCallback(() => {
    if (!newestReleaseDate) return;
    try {
      localStorage.setItem(SEEN_KEY, newestReleaseDate);
    } catch {}
    setSeenDate(newestReleaseDate);
  }, []);
  const unseen = newestReleaseDate !== undefined && seenDate !== newestReleaseDate;
  return [unseen, markSeen] as const;
}

const dayText = new Intl.DateTimeFormat("vi-VN", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const HIGHLIGHTS = 5;

type Shown = "closed" | "highlights" | "all";

function shownChanges(changes: string[], shown: Shown): string[] {
  if (shown === "closed") return [];
  if (shown === "all" || changes.length <= HIGHLIGHTS + 1) return changes;
  return changes.slice(0, HIGHLIGHTS);
}

function ChangeList({
  changes,
  startsAs,
  children,
}: {
  changes: string[];
  startsAs: Shown;
  children: ReactNode;
}) {
  const [shown, setShown] = useState<Shown>(startsAs);
  const visible = shownChanges(changes, shown);
  const hidden = changes.length - visible.length;
  return (
    <section className="flex flex-col gap-2">
      <h3>
        <button
          type="button"
          aria-expanded={shown !== "closed"}
          className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-baseline gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setShown(shown === "closed" ? "all" : "closed")}
        >
          {children}
          <ChevronRight
            className={cn(
              "ml-auto size-4 self-center text-muted-foreground transition-transform",
              shown !== "closed" && "rotate-90",
            )}
          />
        </button>
      </h3>
      {visible.length > 0 && (
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          {visible.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      )}
      {shown === "highlights" && hidden > 0 && (
        <Button className="self-start" size="sm" variant="outline" onClick={() => setShown("all")}>
          Xem thêm {hidden} thay đổi
        </Button>
      )}
    </section>
  );
}

export function ChangelogDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Tính năng mới</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-4">
          {nextBuildChanges.length > 0 && (
            <ChangeList changes={nextBuildChanges} startsAs="highlights">
              <span className="font-medium">Bản tiếp theo</span>
            </ChangeList>
          )}
          {releasesNewestFirst.map((release, index) => (
            <ChangeList
              key={release.version}
              changes={release.changes}
              startsAs={index === 0 ? "highlights" : "closed"}
            >
              <span className="font-medium tabular-nums">Bản {release.version}</span>
              <span className="text-muted-foreground">
                {dayText.format(new Date(release.date))}
              </span>
            </ChangeList>
          ))}
        </div>
      </DialogPopup>
    </Dialog>
  );
}
