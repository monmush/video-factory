import { describe, expect, it } from "vitest";
import type { LiveDirection } from "./live-plan";
import {
  filedSignature,
  type MaterialItem,
  madeInPlace,
  materialOfVideo,
  materialState,
  reuseSavings,
  sceneIdOfVideo,
  supersededItems,
  unkeptItemsOf,
} from "./material";
import type { Picture } from "./shot-list";
import type { ShotPlan } from "./shot-plan";
import { clearShot } from "./video-fix";
import type { JobFrame, JobShot, VideoJob } from "./video-job";

const NOW = "2026-11-25T10:00:00.000Z";

const frame = (keyframe: string, patch: Partial<JobFrame> = {}): JobFrame => ({
  id: `kf:${keyframe}`,
  keyframe,
  kind: "character",
  characterId: "a",
  file: `${keyframe}.png`,
  source: "generated",
  costUsd: 0.05,
  retried: false,
  ...patch,
});

const shot = (index: number, keyframe: string, patch: Partial<JobShot> = {}): JobShot => ({
  index,
  route: "motion",
  keyframe,
  kind: "speaker",
  framing: null,
  lineIndex: 0,
  characterId: "a",
  speaker: "A",
  text: "",
  visual: "",
  productId: null,
  state: "done",
  clip: `shot-${index}.mp4`,
  clipSec: 5,
  brief: `Cảnh ${index}`,
  retried: false,
  failures: 0,
  ...patch,
});

const live = { plan: { routes: [] } } as unknown as LiveDirection;

const finished = (patch: Partial<VideoJob> = {}): VideoJob => ({
  version: 4,
  sessionId: "s",
  scriptId: "1",
  seriesId: "x",
  status: "done",
  queuedAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
  title: "T",
  lines: [],
  useEnvironment: true,
  placeId: "room",
  live,
  final: "final.mp4",
  frames: [frame("close")],
  shots: [shot(0, "close")],
  ...patch,
});

const PICTURES: Picture[] = [
  {
    id: "close",
    kind: "character",
    characterId: "a",
    people: ["a"],
    products: [],
    productSize: null,
    framing: "close-up",
    description: "A smiles",
  },
];

const ASSETS = [
  { id: "a", images: [{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "a4" }] },
  { id: "room", images: [{ id: "r1" }, { id: "r2" }, { id: "r3" }] },
];

const filed = (job: VideoJob) =>
  materialOfVideo(job, PICTURES, ASSETS).map((d) => `${d.kind}:${d.source.file}`);

describe("materialOfVideo", () => {
  it("files a generated picture and its silent moving clip", () => {
    expect(filed(finished())).toEqual(["picture:close.png", "clip:shot-0.mp4"]);
  });

  it("leaves out a picture the still check complained about, and its clip", () => {
    expect(filed(finished({ frames: [frame("close", { check: "two noses" })] }))).toEqual([]);
  });

  it("never files a speaking clip", () => {
    const shots = [shot(0, "close", { speech: "line-0.mp3" })];
    expect(filed(finished({ shots }))).toEqual(["picture:close.png"]);
  });

  it("never files a product picture", () => {
    const frames = [frame("cup", { kind: "product", productId: "p" })];
    expect(filed(finished({ frames, shots: [shot(0, "cup")] }))).toEqual([]);
  });

  it("files what a video still being made has captured so far", () => {
    const making = finished({
      status: "running",
      final: undefined,
      frames: [frame("close"), frame("far", { file: undefined, requestId: "r" })],
      shots: [shot(0, "close", { state: "rendering", clip: undefined }), shot(1, "close")],
    });
    expect(filed(making)).toEqual(["picture:close.png", "clip:shot-1.mp4"]);
  });

  it("files nothing from a video made without a plan", () => {
    expect(filed(finished({ live: undefined }))).toEqual([]);
  });

  it("never files a clip that was itself taken from the store, nor a picture taken from it", () => {
    expect(filed(finished({ shots: [shot(0, "close", { reused: "c1" })] }))).toEqual([
      "picture:close.png",
    ]);
    expect(filed(finished({ frames: [frame("close", { source: "material" })] }))).toEqual([]);
  });

  it("carries the key a picture stands for, and the scene's seats and props on the master", () => {
    const plan = {
      seats: [{ characterId: "a", side: "centre", looks: "camera", behind: "a wall" }],
      props: [{ name: "teapot", where: "on the table" }],
    } as unknown as ShotPlan;
    const frames = [frame("wide", { kind: "wide", material: "K" }), frame("close")];
    const [master, close] = materialOfVideo(finished({ plan, frames }), PICTURES, ASSETS);
    expect(master).toMatchObject({ role: "scene", key: "K" });
    expect(master?.scene).toEqual({
      seats: [{ characterId: "a", side: "centre", looks: "camera", behind: "a wall" }],
      props: [{ name: "teapot", where: "on the table" }],
    });
    expect(close).not.toHaveProperty("scene");
  });

  it("records the reference photos a picture was made from", () => {
    const [picture] = materialOfVideo(finished(), PICTURES, ASSETS);
    expect(picture?.madeFrom).toEqual([
      { assetId: "a", imageIds: ["a1", "a2", "a3"] },
      { assetId: "room", imageIds: ["r1", "r2"] },
    ]);
  });
});

describe("the place an item belongs to", () => {
  it("is only a place recorded on it, never a guess from its cast", () => {
    const castOnly = { madeFrom: [{ assetId: "a", imageIds: ["a1"] }] };
    expect(madeInPlace(castOnly, "room")).toBe(false);
    expect(madeInPlace(castOnly, undefined)).toBe(false);
    const inRoom = { madeFrom: [...castOnly.madeFrom, { assetId: "room", imageIds: ["r1"] }] };
    expect(madeInPlace(inRoom, "room")).toBe(true);
    expect(madeInPlace(inRoom, "garden")).toBe(false);
  });

  it("is the video's own place even when that place has left the library, which outdates it", () => {
    const [draft] = materialOfVideo(finished(), PICTURES, [ASSETS[0] as (typeof ASSETS)[0]]);
    expect(draft?.madeFrom).toContainEqual({ assetId: "room", imageIds: [] });
    const filed = {
      ...draft,
      id: "p",
      file: "p.png",
      kept: false,
      reusable: true,
      uses: [],
    } as unknown as MaterialItem;
    expect(materialState(filed, [ASSETS[0] as (typeof ASSETS)[0]])).toBe("outdated");
  });
});

describe("filedSignature", () => {
  it("changes when a video being made captures another picture, and again when it finishes", () => {
    const making = finished({ status: "running", final: undefined, shots: [] });
    const more = { ...making, frames: [...making.frames, frame("far")] };
    const flagged = { ...making, frames: [...making.frames, frame("far", { check: "text" })] };
    expect(filedSignature(more)).not.toBe(filedSignature(making));
    expect(filedSignature(flagged)).toBe(filedSignature(making));
    expect(filedSignature(finished())).not.toBe(filedSignature(making));
    expect(filedSignature({ ...making, frames: [] })).toBeNull();
  });
});

const item = (patch: Partial<MaterialItem> = {}): MaterialItem => ({
  id: "i",
  kind: "picture",
  role: "character",
  file: "i.png",
  framing: "",
  description: "",
  caption: "",
  people: ["a"],
  madeFrom: [{ assetId: "a", imageIds: ["a1", "a2"] }],
  costUsd: null,
  source: { sessionId: "s", scriptId: "1", file: "close.png", title: "T", at: NOW },
  kept: false,
  reusable: true,
  uses: [],
  ...patch,
});

describe("supersededItems", () => {
  it("retires a redone picture under its key at once, and the rest only when the video is finished", () => {
    const redoing = finished({
      status: "running",
      final: undefined,
      shots: [],
      frames: [frame("close", { file: "close-2.png", material: "k" })],
    });
    const drafts = materialOfVideo(redoing, PICTURES, ASSETS);
    const redone = item({ id: "k" });
    const notMadeYet = item({ id: "far", source: { ...item().source, file: "far.png" } });
    expect(supersededItems([redone, notMadeYet], drafts, false)).toEqual([redone]);
    expect(supersededItems([redone, notMadeYet], drafts, true)).toEqual([redone, notMadeYet]);
  });
});

describe("materialState", () => {
  it("goes out of date when a photo it was made from is removed", () => {
    expect(materialState(item(), [{ id: "a", images: [{ id: "a1" }] }])).toBe("outdated");
  });

  it("stays current when a photo is added", () => {
    const more = [{ id: "a", images: [{ id: "a1" }, { id: "a2" }, { id: "a5" }] }];
    expect(materialState(item(), more)).toBe("current");
  });
});

describe("sceneIdOfVideo", () => {
  const withMaster = (master: Partial<JobFrame>) =>
    finished({
      live: {
        plan: { routes: [], keyframes: [{ id: "m", kind: "master" }] },
      } as unknown as LiveDirection,
      frames: [frame("m", { kind: "wide", ...master })],
    });

  it("is the store item filed for the video's own master", () => {
    const filedMaster = item({ id: "filed", source: { ...item().source, file: "m.png" } });
    expect(sceneIdOfVideo(withMaster({}), [item(), filedMaster])).toBe("filed");
  });

  it("is the store item the master was taken from", () => {
    expect(sceneIdOfVideo(withMaster({ source: "material", material: "earlier" }), [])).toBe(
      "earlier",
    );
  });
});

describe("unkeptItemsOf", () => {
  const packed = [{ sessionId: "s", scriptId: "1" }];
  const use = { sessionId: "s", scriptId: "2", at: NOW };

  it("gives up what nobody kept or reused and keeps a picture whose clip was reused", () => {
    const items = [
      item({ id: "kept", kept: true }),
      item({ id: "used", uses: [use] }),
      item({ id: "picture" }),
      item({ id: "clip", kind: "clip", pictureId: "picture", uses: [use] }),
      item({ id: "lonely" }),
      item({ id: "lonely-clip", kind: "clip", pictureId: "lonely" }),
      item({ id: "other", source: { ...item().source, scriptId: "9" } }),
    ];
    expect(unkeptItemsOf(items, packed).map((i) => i.id)).toEqual(["lonely", "lonely-clip"]);
  });
});

describe("reuseSavings", () => {
  const takenPicture = frame("a", { source: "material", material: "m-pic", reuseSavedUsd: 0.05 });
  const replayedClip = shot(0, "a", { reused: "m-clip", reuseSavedUsd: 0.4 });

  it("adds a reused picture and a replayed clip", () => {
    const savings = reuseSavings({ frames: [takenPicture, frame("b")], shots: [replayedClip] });
    expect(savings?.items).toBe(2);
    expect(savings?.usd).toBeCloseTo(0.45);
  });

  it("stops counting a replayed clip once its shot is made again", () => {
    expect(reuseSavings({ frames: [takenPicture], shots: [clearShot(replayedClip)] })).toEqual({
      usd: 0.05,
      items: 1,
    });
  });

  it("does not know the saving of a reuse recorded before amounts were kept", () => {
    const { reuseSavedUsd: _, ...unrecorded } = takenPicture;
    expect(reuseSavings({ frames: [unrecorded], shots: [replayedClip] })).toBeNull();
  });
});
