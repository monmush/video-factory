import { describe, expect, it } from "vitest";
import type { Script } from "./ipc";
import { stacksOf } from "./versions";
import { scriptRows, stagingRows } from "./video-rows";

const script = (id: string, fields: Partial<Script> = {}): Script => ({
  id,
  title: id,
  hook: "",
  lines: [{ characterId: "c", speaker: "C", text: "Trà ngon" }],
  productIds: [],
  staging: "",
  status: "ready",
  brief: { kind: "topic", targetSec: 45 },
  mark: null,
  pinned: false,
  deletedAt: null,
  createdAt: "1",
  updatedAt: "",
  ...fields,
});

const version = (id: string, of: string, createdAt: string) =>
  script(id, { versionOf: of, brief: { kind: "copy", sourceId: of }, createdAt });

const ids = (scripts: Script[]) => scripts.map((s) => s.id);

describe("the rows of Kịch bản and Dàn dựng", () => {
  const scripts = [
    script("a"),
    version("a2", "a", "2"),
    script("made"),
    script("writing", { status: "writing", lines: [] }),
    script("pinned", { pinned: true }),
    version("a3", "a", "3"),
  ];

  it("are one list in one order, the script step adding only scripts not ready to stage", () => {
    for (const stacked of [true, false]) {
      const stacks = stacksOf(scripts, {});
      const onScripts = ids(scriptRows(scripts, stacks, stacked));
      expect(ids(stagingRows(scripts, stacks, stacked))).toEqual(
        onScripts.filter((id) => id !== "writing"),
      );
    }
  });

  it("fold the versions of a script into the chosen one, at its family's place", () => {
    const picked = stacksOf(scripts, { a: { scriptId: "a2", pickedAt: "9" } });
    expect(ids(stagingRows(scripts, picked, true))).toEqual(["pinned", "a2", "made"]);
    expect(ids(stagingRows(scripts, picked, false))).toEqual(["pinned", "a", "a2", "made", "a3"]);
  });
});
