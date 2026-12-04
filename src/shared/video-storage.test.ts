import { describe, expect, it } from "vitest";
import { plannedJob } from "./job.fixture";
import type { VideoJob } from "./video-job";
import { packable, packedEntries, spentEntries } from "./video-storage";

function finishedJob(): VideoJob {
  const base = plannedJob();
  const [frame] = base.frames;
  const [shot] = base.shots;
  const [segment] = base.segments ?? [];
  if (!frame || !shot || !segment) throw new Error("fixture changed");
  return {
    ...base,
    status: "done",
    final: "final-r2.mp4",
    dialogue: "dialogue-r2.mp3",
    frames: [{ ...frame, file: "frame-a-r2.png" }],
    shots: [{ ...shot, clip: "shot-01-r2.mp4" }],
    segments: [{ ...segment, clip: "speech-line-1-r2.mp4" }],
    previous: {
      frames: [{ ...frame, file: "frame-a-r1.png" }],
      shots: [{ ...shot, clip: "shot-01-r1.mp4" }],
      segments: [{ ...segment, clip: "speech-line-1-r1.mp4" }],
      final: "final-r1.mp4",
    },
  };
}

const FOLDER = [
  "job.json",
  "notes.md",
  "final-r2.ass",
  "final-r2.mp4",
  "final-r2-nosub.mp4",
  "dialogue-r2.mp3",
  "frame-a-r2.png",
  "shot-01-r2.mp4",
  "speech-line-1-r2.mp4",
  "shot-01-r2-rejected-K1.mp4",
  "frame-a-r1.png",
  "shot-01-r1.mp4",
  "speech-line-1-r1.mp4",
  "final-r1.mp4",
  "frame-a-r0.png",
  "audio-01.mp3",
  "assembly",
  "speech-work",
  "shot-02.check",
  "small",
];

describe("spentEntries", () => {
  it("keeps the files of the cut and of the previous version and gives up everything else", () => {
    expect(spentEntries(finishedJob(), FOLDER).sort()).toEqual(
      [
        "final-r2-nosub.mp4",
        "speech-line-1-r2.mp4",
        "shot-01-r2-rejected-K1.mp4",
        "speech-line-1-r1.mp4",
        "frame-a-r0.png",
        "audio-01.mp3",
        "assembly",
        "speech-work",
        "shot-02.check",
      ].sort(),
    );
  });

  it("never lists files that are not media", () => {
    const spent = spentEntries(finishedJob(), FOLDER);
    expect(spent).not.toContain("job.json");
    expect(spent).not.toContain("notes.md");
    expect(spent).not.toContain("final-r2.ass");
  });

  it("gives up nothing while the video is not finished", () => {
    expect(spentEntries({ ...finishedJob(), status: "failed" }, FOLDER)).toEqual([]);
    expect(spentEntries({ ...finishedJob(), final: undefined }, FOLDER)).toEqual([]);
  });

  it("gives up nothing while the video is being re-cut", () => {
    expect(spentEntries({ ...finishedJob(), recut: true }, FOLDER)).toEqual([]);
  });

  it("gives up nothing in a folder that still holds the files of the old way of making videos", () => {
    expect(spentEntries({ ...finishedJob(), oldFiles: true }, FOLDER)).toEqual([]);
  });
});

const PACKED_AT = "2026-12-04T10:00:00.000Z";

describe("packedEntries", () => {
  it("keeps only the finished video, the dialogue, the small pictures and files that are not media", () => {
    expect(packedEntries({ ...finishedJob(), packedAt: PACKED_AT }, FOLDER).sort()).toEqual(
      FOLDER.filter(
        (name) =>
          ![
            "job.json",
            "notes.md",
            "final-r2.ass",
            "final-r2.mp4",
            "dialogue-r2.mp3",
            "small",
          ].includes(name),
      ).sort(),
    );
  });

  it("gives up nothing before the video is recorded as packed", () => {
    expect(packedEntries(finishedJob(), FOLDER)).toEqual([]);
  });

  it("gives up nothing for a packed record that is not a finished video at rest", () => {
    const packed = { ...finishedJob(), packedAt: PACKED_AT };
    expect(packedEntries({ ...packed, status: "failed" }, FOLDER)).toEqual([]);
    expect(packedEntries({ ...packed, recut: true }, FOLDER)).toEqual([]);
    expect(packedEntries({ ...packed, oldFiles: true }, FOLDER)).toEqual([]);
  });
});

describe("packable", () => {
  it("is a finished video at rest that is not packed yet and has no old-way files", () => {
    expect(packable(finishedJob())).toBe(true);
    expect(packable({ ...finishedJob(), packedAt: PACKED_AT })).toBe(false);
    expect(packable({ ...finishedJob(), recut: true })).toBe(false);
    expect(packable({ ...finishedJob(), oldFiles: true })).toBe(false);
    expect(packable({ ...finishedJob(), status: "failed" })).toBe(false);
  });
});
