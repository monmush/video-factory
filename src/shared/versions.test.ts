import { describe, expect, it } from "vitest";
import { numberScripts } from "./board";
import type { Script } from "./ipc";
import { appendVersion, copyScript, shownOrder, stacksOf, underIds, versionRoot } from "./versions";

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
  createdAt: "",
  updatedAt: "",
  ...fields,
});

const insert = (scripts: Script[], sourceId: string, id: string) => {
  const source = scripts.find((s) => s.id === sourceId) as Script;
  const { copy, index } = copyScript(scripts, source, { id, now: "t" });
  scripts.splice(index, 0, copy);
  return copy;
};

describe("new versions of a script sent to video", () => {
  it("copies the content as a ready card right after the original", () => {
    const scripts = [script("a"), script("b")];
    const copy = insert(scripts, "a", "a2");
    expect(scripts.map((s) => s.id)).toEqual(["a", "a2", "b"]);
    expect(copy).toMatchObject({
      status: "ready",
      lines: scripts[0]?.lines,
      versionOf: "a",
      version: 2,
      brief: { kind: "copy", sourceId: "a", targetSec: 45 },
    });
    copy.lines[0] = { characterId: "c", speaker: "C", text: "khác" };
    expect(scripts[0]?.lines[0]?.text).toBe("Trà ngon");
  });

  it("numbers versions along the chain and places them after its last live version", () => {
    const scripts = [script("a"), script("b")];
    insert(scripts, "a", "a2");
    const third = insert(scripts, "a", "a3");
    expect(third.version).toBe(3);
    expect(scripts.map((s) => s.id)).toEqual(["a", "a2", "a3", "b"]);
    const fourth = insert(scripts, "a2", "a4");
    expect(fourth).toMatchObject({ versionOf: "a", version: 4 });
    expect(versionRoot(fourth)).toBe("a");
  });

  it("gives a copy its own number and leaves every other card's number as it was", () => {
    const scripts = [script("a", { number: 1 }), script("b", { number: 2 })];
    const copy = insert(scripts, "a", "a2");
    numberScripts(scripts);
    expect(scripts.map((s) => [s.id, s.number])).toEqual([
      ["a", 1],
      ["a2", 3],
      ["b", 2],
    ]);
    expect(copy.number).toBe(3);
  });

  it("leaves no gap after a deleted or undone version", () => {
    const scripts = [script("a")];
    const second = insert(scripts, "a", "a2");
    second.deletedAt = "t";
    expect(insert(scripts, "a", "a3").version).toBe(2);
    expect(scripts.map((s) => s.id)).toEqual(["a", "a3", "a2"]);
  });
});

const variant = (id: string, sourceId: string, createdAt: string, fields: Partial<Script> = {}) =>
  script(id, { brief: { kind: "variant", sourceId }, createdAt, ...fields });

const copyOf = (id: string, sourceId: string, root: string, createdAt: string) =>
  script(id, { brief: { kind: "copy", sourceId }, versionOf: root, createdAt });

const shape = (scripts: Script[], picks = {}) =>
  stacksOf(scripts, picks).map((s) => ({
    top: s.top.id,
    members: s.members.map((m) => m.id),
  }));

describe("versions of one script stacked together", () => {
  it("puts a variant of a variant in its grandparent's stack, at the first member's place", () => {
    const scripts = [
      script("x", { createdAt: "1" }),
      script("a", { createdAt: "1" }),
      variant("b", "a", "2"),
      variant("c", "b", "3"),
    ];
    expect(shape(scripts)).toEqual([
      { top: "x", members: ["x"] },
      { top: "c", members: ["a", "b", "c"] },
    ]);
  });

  it("follows a chain of copies to the original", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      copyOf("a2", "a", "a", "2"),
      copyOf("a3", "a2", "a", "3"),
    ];
    expect(shape(scripts)).toEqual([{ top: "a3", members: ["a", "a2", "a3"] }]);
  });

  it("keeps children together when the parent between them is deleted", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      variant("b", "a", "2", { deletedAt: "9" }),
      variant("c", "b", "3"),
      variant("d", "b", "4"),
      variant("e", "gone", "5"),
      variant("f", "gone", "6"),
    ];
    expect(shape(scripts)).toEqual([
      { top: "d", members: ["a", "c", "d"] },
      { top: "f", members: ["e", "f"] },
    ]);
  });

  it("shows the picked version on top and hides the others", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      variant("b", "a", "2"),
      variant("c", "a", "3"),
    ];
    const stacks = stacksOf(scripts, { a: { scriptId: "a", pickedAt: "4" } });
    expect(stacks[0]?.top.id).toBe("a");
    expect(underIds(stacks)).toEqual(["b", "c"]);
  });

  it("puts a version made after the pick on top", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      variant("b", "a", "2"),
      variant("c", "a", "5"),
    ];
    expect(shape(scripts, { a: { scriptId: "a", pickedAt: "4" } })[0]?.top).toBe("c");
  });

  it("falls back to the newest version when the picked one is deleted", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      variant("b", "a", "3"),
      variant("c", "a", "2", { deletedAt: "5" }),
    ];
    expect(shape(scripts, { a: { scriptId: "c", pickedAt: "4" } })).toEqual([
      { top: "b", members: ["a", "b"] },
    ]);
  });

  it("does not loop forever on scripts that point at each other", () => {
    const scripts = [variant("a", "b", "1"), variant("b", "a", "2")];
    expect(shape(scripts)).toEqual([{ top: "b", members: ["a", "b"] }]);
  });
});

describe("a new version made by the assistant", () => {
  it("keeps every existing card's number and its stack where the original sits", () => {
    const scripts = [script("a"), script("b"), script("c")];
    const copy = appendVersion(scripts, scripts[1] as Script, { id: "b2", now: "t" });
    expect(scripts.map((s) => s.id)).toEqual(["a", "b", "c", "b2"]);
    expect(copy).toMatchObject({ versionOf: "b", version: 2 });
    expect(stacksOf(scripts, {}).map((stack) => stack.root)).toEqual(["a", "b", "c"]);
  });
});

describe("the order every step lists videos in", () => {
  const variant = (id: string, sourceId: string, createdAt: string) =>
    script(id, { brief: { kind: "variant", sourceId, targetSec: 45 }, createdAt });

  it("keeps a later variant at its family's place when versions are stacked, as the script board shows it", () => {
    const scripts = [
      script("a", { createdAt: "1" }),
      script("b", { createdAt: "2" }),
      variant("a9", "a", "3"),
    ];
    const stacks = stacksOf(scripts, {});
    expect(shownOrder(scripts, stacks, true).map((s) => s.id)).toEqual(["a9", "a", "b"]);
    expect(shownOrder(scripts, stacks, false).map((s) => s.id)).toEqual(["a", "b", "a9"]);
  });

  it("puts pinned scripts first on every step", () => {
    const scripts = [script("a"), script("b", { pinned: true })];
    expect(shownOrder(scripts, stacksOf(scripts, {}), true).map((s) => s.id)).toEqual(["b", "a"]);
  });
});
