import { describe, expect, it } from "vitest";
import type { Script, Session } from "./ipc";
import { partOpens, type VideoPart } from "./video-parts";

const script = (id: string, fields: Partial<Script> = {}) =>
  ({
    id,
    title: id,
    status: "ready",
    lines: [{ characterId: "c1", speaker: "A", text: "Xin chào" }],
    pinned: false,
    deletedAt: null,
    createdAt: "2026-12-01",
    ...fields,
  }) as Script;

const session = (committedScriptIds: string[]) =>
  ({ id: "b1", approvedAt: "2026-12-02", committedScriptIds }) as Session;

const parts: VideoPart[] = ["scripts", "staging", "videos"];

describe("partOpens", () => {
  it("does not open the Video part of a video not yet sent to the Video step", () => {
    expect(partOpens("videos", "a", session([]), [script("a")])).toBe(false);
    expect(partOpens("staging", "a", session([]), [script("a")])).toBe(true);
  });

  it("opens the Video part once the video is sent", () => {
    expect(partOpens("videos", "a", session(["a"]), [script("a")])).toBe(true);
  });

  it("opens only the script while it is still being written", () => {
    const writing = script("a", { status: "writing", lines: [] });
    expect(parts.filter((part) => partOpens(part, "a", session(["a"]), [writing]))).toEqual([
      "scripts",
    ]);
  });

  it("opens nothing for a script that left the board", () => {
    const gone = script("a", { deletedAt: "2026-12-03" });
    expect(parts.filter((part) => partOpens(part, "a", session(["a"]), [gone]))).toEqual([]);
  });
});
