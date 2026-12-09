import { describe, expect, it } from "vitest";
import { foldedRuns, VISIBLE_AT_RUN_END } from "./folded-runs";

const isTool = (line: string) => line.startsWith("tool");

describe("folding runs of tool activity in the assistant log", () => {
  it("folds a long run and keeps its most recent lines visible", () => {
    const lines = ["ask", ...Array.from({ length: 15 }, (_, i) => `tool ${i + 1}`), "answer"];
    const entries = foldedRuns(lines, isTool);
    expect(entries[0]).toEqual({ kind: "item", item: "ask" });
    expect(entries[1]).toEqual({
      kind: "folded",
      items: lines.slice(1, 16 - VISIBLE_AT_RUN_END),
    });
    expect(entries.slice(2).map((e) => (e.kind === "item" ? e.item : null))).toEqual([
      "tool 14",
      "tool 15",
      "answer",
    ]);
  });

  it("never hides a line that breaks the run, such as one that can be undone", () => {
    const lines = [
      "tool 1",
      "tool 2",
      "tool 3",
      "undoable",
      "tool 4",
      "tool 5",
      "tool 6",
      "tool 7",
    ];
    const entries = foldedRuns(lines, isTool);
    const shown = entries.flatMap((e) => (e.kind === "item" ? [e.item] : []));
    expect(shown).toContain("undoable");
    expect(entries.filter((e) => e.kind === "folded")).toEqual([
      { kind: "folded", items: ["tool 4", "tool 5"] },
    ]);
  });
});
