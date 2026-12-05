import { newestReleaseDate, nextBuildChanges, releasesNewestFirst } from "@shared/changelog";
import { type ReactNode, useCallback, useState } from "react";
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

function ChangeList({ changes, children }: { changes: string[]; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-baseline gap-2">{children}</h3>
      <ul className="flex list-disc flex-col gap-1.5 pl-5">
        {changes.map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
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
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-5 py-4">
          {nextBuildChanges.length > 0 && (
            <ChangeList changes={nextBuildChanges}>
              <span className="font-medium">Bản tiếp theo</span>
            </ChangeList>
          )}
          {releasesNewestFirst.map((release) => (
            <ChangeList key={release.version} changes={release.changes}>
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
