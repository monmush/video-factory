import { describe, expect, it } from "vitest";
import { numberScripts } from "./board";
import type { Script } from "./ipc";
import { AUTO_MODELS } from "./models";
import {
  batchFolderName,
  type ExportVideo,
  exportableVideos,
  exportPlan,
  freeFileName,
  pickAllChange,
  pickedVideos,
  sameFileName,
} from "./video-export";
import { type JobStatus, newJob, type VideoJob } from "./video-job";

const script = (id: string, title: string, extra: Partial<Script> = {}): Script =>
  ({ id, title, status: "ready", pinned: false, deletedAt: null, ...extra }) as Script;

function job(scriptId: string, status: JobStatus, final?: string, finalSec?: number): VideoJob {
  const base = newJob({
    sessionId: "s",
    seriesId: "series",
    scriptId,
    title: `job ${scriptId}`,
    lines: [],
    useEnvironment: false,
    models: AUTO_MODELS,
    now: "2026-11-20T10:00:00.000Z",
  });
  return { ...base, status, final, finalSec };
}

const everything = (videos: ExportVideo[]) =>
  pickedVideos(videos.map((v) => ({ ...v, picked: true })));

describe("which finished videos are offered for saving", () => {
  const scripts = [
    script("a", "Một"),
    script("b", "Hai"),
    script("c", "Ba", { pinned: true }),
    script("d", "Bốn", { status: "writing" }),
    script("e", "Năm", { deletedAt: "2026-11-01" }),
  ];
  const jobs = new Map([
    ["a", job("a", "running")],
    ["b", job("b", "done", "b.mp4", 47)],
    ["c", job("c", "done", "c.mp4", 62)],
    ["d", job("d", "done", "d.mp4")],
    ["e", job("e", "done", "e.mp4")],
  ]);
  numberScripts(scripts);
  const videos = exportableVideos(scripts, jobs);

  it("lists only finished videos under their board numbers, one file each", () => {
    expect(videos.map((v) => [v.number, v.title, v.seconds])).toEqual([
      [1, "Ba", 62],
      [3, "Hai", 47],
    ]);
  });
});

describe("selecting videos to save", () => {
  const scripts = [script("a", "Một"), script("b", "Hai"), script("c", "Ba")];
  const offered = (picked: string[]) =>
    exportableVideos(
      scripts,
      new Map(
        ["a", "b", "c"].map((id) => [
          id,
          { ...job(id, "done", `${id}.mp4`), ...(picked.includes(id) ? { picked: true } : {}) },
        ]),
      ),
    );

  it("saves the selected videos only, each in the version in use", () => {
    const picks = pickedVideos(offered(["c", "a"]));
    expect(picks.map((p) => p.scriptId)).toEqual(["a", "c"]);
    expect(exportPlan(offered(["c", "a"]), picks).files.map((f) => f.final)).toEqual([
      "a.mp4",
      "c.mp4",
    ]);
  });

  it("selects every video unless all are selected, then clears them all", () => {
    expect(pickAllChange(offered(["a"]))).toEqual({ scriptIds: ["a", "b", "c"], picked: true });
    expect(pickAllChange(offered(["a", "b", "c"]))).toEqual({
      scriptIds: ["a", "b", "c"],
      picked: false,
    });
  });
});

describe("file names", () => {
  const scripts = [
    script("x", "x"),
    script("a", 'Trà đạo: rót trà / cho "khách"'),
    script("b", "Hai"),
  ];
  numberScripts(scripts);
  const videos = exportableVideos(
    scripts,
    new Map([
      ["a", job("a", "done", "a.mp4")],
      ["b", job("b", "done", "b.mp4")],
    ]),
  );

  it("names by board number and title", () => {
    const plan = exportPlan(videos, everything(videos));
    expect(plan.files.map((f) => [f.base, f.final])).toEqual([
      ["02 Trà đạo rót trà cho khách", "a.mp4"],
      ["03 Hai", "b.mp4"],
    ]);
  });

  it("refuses a video that is not finished or does not exist", () => {
    const [pick] = everything(videos);
    const plan = exportPlan(videos, [
      { scriptId: "zz", version: pick?.version ?? "" },
      { scriptId: "b", version: pick?.version ?? "" },
    ]);
    expect(plan.files.map((f) => f.scriptId)).toEqual(["b"]);
    expect(plan.unknown).toEqual([{ scriptId: "zz", version: pick?.version }]);
  });

  it("never reuses a name already in the folder, whatever its case or accent encoding", () => {
    const taken = new Set(["02 trà.mp4".normalize("NFD"), "02 TRÀ 2.mp4"].map(sameFileName));
    expect(freeFileName("02 Trà", taken)).toBe("02 Trà 3.mp4");
    expect(freeFileName("03 Hai", taken)).toBe("03 Hai.mp4");
  });

  it("names a batch folder by its series and the local day it was saved", () => {
    const justAfterMidnight = new Date(2026, 2, 5, 0, 30);
    expect(batchFolderName({ series: "Trà / Đạo", session: "Lô 1" }, justAfterMidnight)).toBe(
      "Trà Đạo 2026-03-05",
    );
    expect(batchFolderName({ series: ".Nháp", session: "Lô 1" }, justAfterMidnight)).toBe(
      "Nháp 2026-03-05",
    );
    expect(batchFolderName({ series: " ", session: "Lô 1" }, justAfterMidnight)).toBe(
      "Lô 1 2026-03-05",
    );
  });
});
