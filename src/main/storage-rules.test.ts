import { describe, expect, it } from "vitest";
import { isOldLeftover, orphanLookFiles, SETTLED_MS, sharePlans } from "./storage-rules";

const NOW = 1_000_000_000;
const OLD = NOW - SETTLED_MS - 1;
const DAY = 24 * 60 * 60 * 1000;

describe("orphanLookFiles", () => {
  const file = (name: string, changedMs = OLD) => ({ name, changedMs });

  it("removes only settled media files that look.json does not name", () => {
    const files = [
      file("character-a-1.png"),
      file("character-a-0.png"),
      file("character-b-2.png", NOW - 1000),
      file("look.json"),
    ];
    expect(orphanLookFiles(files, ["character-a-1.png"], NOW).map((f) => f.name)).toEqual([
      "character-a-0.png",
    ]);
  });
});

describe("isOldLeftover", () => {
  it("removes day-old partial downloads and never a voice sample", () => {
    expect(isOldLeftover("assets", "cutout.png.part", NOW - DAY - 1, NOW)).toBe(true);
    expect(isOldLeftover("voices", "v1.abc.tmp.mp3", NOW - DAY - 1, NOW)).toBe(true);
    expect(isOldLeftover("voices", "v1.abc.download", NOW - DAY - 1, NOW)).toBe(true);
    expect(isOldLeftover("voices", "v1.mp3", NOW - 10 * DAY, NOW)).toBe(false);
    expect(isOldLeftover("voices", "v1.abc.tmp.mp3", NOW - 1000, NOW)).toBe(false);
  });
});

describe("sharePlans", () => {
  it("keeps the first path in sorted order as the source of each set of identical files", () => {
    const plans = sharePlans([
      { path: "/m/b.mp4", hash: "x" },
      { path: "/m/c.png", hash: "y" },
      { path: "/m/a.mp4", hash: "x" },
      { path: "/m/c2.mp4", hash: "x" },
    ]);
    expect(plans).toEqual([{ source: "/m/a.mp4", targets: ["/m/b.mp4", "/m/c2.mp4"] }]);
  });
});
