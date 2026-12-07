import { describe, expect, it } from "vitest";
import type { Series, Workspace } from "./ipc";
import type { SeriesGuide } from "./series-guide";
import { canUndoIn, guideChanges, isStored, undoIn, withChanges } from "./turn-changes";

const guide = (tone: string, story: string): SeriesGuide => ({
  lines: { tone: { text: tone }, story: { text: story } },
  productMention: "natural",
  targetSec: 30,
});

describe("undo of a series direction change", () => {
  it("puts back only the part it rewrote, keeping another part changed since", () => {
    const changes = guideChanges("s", guide("vui", "A"), guide("nghiêm", "A"));
    const series = { id: "s", guide: guide("nghiêm", "B") } as unknown as Series;
    const ws = { series: [series], sessions: [] } as unknown as Workspace;
    expect(changes.filter(isStored).every((c) => undoIn(ws, c))).toBe(true);
    expect(series.guide).toEqual(guide("vui", "B"));
  });

  it("refuses when the same part was rewritten since", () => {
    const [change] = guideChanges("s", guide("vui", "A"), guide("nghiêm", "A"));
    const ws = {
      series: [{ id: "s", guide: guide("trầm", "A") }],
      sessions: [],
    } as unknown as Workspace;
    expect(change && isStored(change) && canUndoIn(ws, change)).toBe(false);
  });

  it("keeps the value from before the first of several edits in one turn", () => {
    const first = guideChanges("s", guide("vui", "A"), guide("nghiêm", "A"));
    const second = guideChanges("s", guide("nghiêm", "A"), guide("trầm", "A"));
    expect(withChanges(withChanges(undefined, first), second)).toEqual([
      {
        kind: "guide",
        seriesId: "s",
        field: "tone",
        before: { text: "vui" },
        after: { text: "trầm" },
      },
    ]);
    expect(withChanges(first, guideChanges("s", guide("nghiêm", "A"), guide("vui", "A")))).toEqual(
      [],
    );
  });
});
