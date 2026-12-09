import { describe, expect, it } from "vitest";
import {
  copyDecision,
  DATA_COPY_FORMAT,
  DATA_COPY_VERSION,
  parseDataCopyManifest,
} from "./data-copy";

describe("copyDecision", () => {
  it("never copies the product key, the sharing record or the browser's own folders", () => {
    for (const path of [
      "secrets.json",
      "storage.json",
      "Cache/Cache_Data/index",
      "Local Storage/leveldb/000003.log",
      "Cookies",
      "claude-chat/session.json",
      "claude-code/state.json",
      "Preferences",
    ]) {
      expect(copyDecision(path)).toBe("leave");
    }
  });

  it("never copies paid requests still to be fetched, which belong to the other account", () => {
    expect(copyDecision("orders.json")).toBe("leave");
    expect(copyDecision("attempts/a1.json")).toBe("leave");
  });

  it("copies the records at the top and everything nested in the app's own folders", () => {
    for (const path of [
      "workspace.json",
      "usage.jsonl",
      "requests.jsonl",
      "media/series/session/videos/script/final-r1.mp4",
      "media/series/session/videos/script/job.json",
      "assets/asset-id/ảnh.png",
      "voices/v1.mp3",
      "logs/2026-12-07.log",
      "activity/2026-12.jsonl",
    ]) {
      expect(copyDecision(path)).toBe("copy");
    }
  });

  it("leaves unfinished downloads, temporary records and Finder's files", () => {
    for (const path of [
      "workspace.json.123-abcd.tmp",
      "assets/a/cutout.png.part",
      "voices/v1.abc.download",
      "voices/v1.tmp.mp3",
      "media/s/.DS_Store",
      ".DS_Store",
    ]) {
      expect(copyDecision(path)).toBe("leave");
    }
  });

  it("refuses paths that climb out of the folder or carry a separator", () => {
    expect(copyDecision("media/../secrets.json")).toBe("unsafe-name");
    expect(copyDecision("media//clip.mp4")).toBe("unsafe-name");
    expect(copyDecision("media/a\\b.mp4")).toBe("unsafe-name");
    expect(copyDecision("/workspace.json")).toBe("leave");
  });
});

describe("parseDataCopyManifest", () => {
  const manifest = {
    format: DATA_COPY_FORMAT,
    version: DATA_COPY_VERSION,
    createdAt: "2026-12-07T08:00:00.000Z",
    appVersion: "0.2.0",
    install: "abc",
    platform: "darwin",
    arch: "arm64",
    files: 3,
    bytes: 1200,
  };

  it("reads a manifest from an older copy without the skipped count", () => {
    expect(parseDataCopyManifest(manifest).skipped).toBe(0);
  });

  it("asks for an update when the copy was made by a newer version", () => {
    expect(() => parseDataCopyManifest({ ...manifest, version: DATA_COPY_VERSION + 1 })).toThrow(
      "phiên bản mới hơn",
    );
  });

  it("rejects a file of another kind", () => {
    expect(() => parseDataCopyManifest({ ...manifest, format: "video-factory-setup" })).toThrow(
      "Tệp không hợp lệ.",
    );
  });
});
