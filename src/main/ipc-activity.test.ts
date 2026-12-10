import { describe, expect, it } from "vitest";
import { actionEvent, sessionWorkedOn, toolIsWork } from "./ipc-activity";

describe("actionEvent", () => {
  it("keeps only the ids of the first argument, never keys or text", () => {
    const event = actionEvent(
      "chat:send",
      [{ sessionId: "s", text: "bí mật", refs: [], attachments: [], apiKey: "k" }],
      12,
      null,
    );
    expect(event).toEqual({
      name: "action",
      channel: "chat:send",
      ms: 12,
      ok: true,
      sessionId: "s",
    });
    expect(actionEvent("product-key:save", ["fal-sk-secret"], 3, null)).toEqual({
      name: "action",
      channel: "product-key:save",
      ms: 3,
      ok: true,
    });
  });
});

describe("sessionWorkedOn", () => {
  it("counts a fix and a chat message as work on the batch", () => {
    expect(sessionWorkedOn("video:fix", [{ sessionId: "s", scriptId: "x", changes: [] }])).toBe(
      "s",
    );
    expect(
      sessionWorkedOn("chat:send", [{ sessionId: "s", text: "", refs: [], attachments: [] }]),
    ).toBe("s");
    expect(sessionWorkedOn("session:update", [{ id: "s", name: "Mới" }])).toBe("s");
  });

  it("does not count downloads, ticks, speed, reading jobs or archiving as work", () => {
    expect(sessionWorkedOn("video:save", [{ sessionId: "s", scriptId: "x" }])).toBeNull();
    expect(
      sessionWorkedOn("video:pick", [{ sessionId: "s", scriptIds: [], picked: true }]),
    ).toBeNull();
    expect(
      sessionWorkedOn("video:tempo", [{ sessionId: "s", scriptId: "x", tempo: 1.1 }]),
    ).toBeNull();
    expect(sessionWorkedOn("video:jobs", ["s"])).toBeNull();
    expect(sessionWorkedOn("session:update", [{ id: "s", archived: false }])).toBeNull();
  });

  it("does not count marking a session done or open again as work, or Xong would undo itself", () => {
    expect(sessionWorkedOn("session:update", [{ id: "s", done: true }])).toBeNull();
    expect(sessionWorkedOn("session:update", [{ id: "s", done: false }])).toBeNull();
  });
});

describe("toolIsWork", () => {
  it("counts an outside agent making or fixing a video as work, but not stopping or reading", () => {
    expect(toolIsWork({ name: "make_videos" })).toBe(true);
    expect(toolIsWork({ name: "fix_video" })).toBe(true);
    expect(toolIsWork({ name: "stop_video" })).toBe(false);
    expect(toolIsWork({ name: "read_video", readOnly: true })).toBe(false);
  });
});
