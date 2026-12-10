import { describe, expect, it } from "vitest";
import type { Script, Session } from "./ipc";
import { openedVideo, type SessionStep, searchKeepingVideo } from "./opened-video";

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

const steps: SessionStep[] = ["scripts", "staging", "videos", "download"];

describe("searchKeepingVideo", () => {
  it("sends a video not yet sent to the Video step to the Video list", () => {
    expect(searchKeepingVideo("videos", "a", session([]), [script("a")])).toEqual({});
  });

  it("keeps a video already sent to the Video step opened there", () => {
    expect(searchKeepingVideo("videos", "a", session(["a"]), [script("a")])).toEqual({
      video: "a",
    });
  });

  it("does not open Dàn dựng for a script still being written", () => {
    const writing = script("a", { status: "writing", lines: [] });
    expect(searchKeepingVideo("staging", "a", session([]), [writing])).toEqual({});
    expect(searchKeepingVideo("scripts", "a", session([]), [writing])).toEqual({ script: "a" });
  });

  it("goes to every step's list when nothing is opened or the script left the board", () => {
    const gone = script("a", { deletedAt: "2026-12-03" });
    for (const step of steps) {
      expect(searchKeepingVideo(step, null, session(["a"]), [script("a")])).toEqual({});
      expect(searchKeepingVideo(step, "a", session(["a"]), [gone])).toEqual({});
    }
  });
});

describe("openedVideo", () => {
  it("reads the opened video from each step's own search and none on Tải xuống", () => {
    const search = { script: "s", video: "v" };
    expect(openedVideo("scripts", search)).toBe("s");
    expect(openedVideo("staging", search)).toBe("v");
    expect(openedVideo("videos", search)).toBe("v");
    expect(openedVideo("download", search)).toBeNull();
    expect(openedVideo(null, search)).toBeNull();
  });
});
