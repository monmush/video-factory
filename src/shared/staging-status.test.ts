import { describe, expect, it } from "vitest";
import { buildDirection } from "./build-direction";
import { batchToMake } from "./cost/estimate";
import type { DirectionEntry } from "./direction";
import type { Script } from "./ipc";
import { AUTO_MODELS } from "./models";
import { PACE_OF_VIDEOS_MADE_BEFORE_PACES } from "./pace";
import { builtinRecipe } from "./recipe";
import { readShotList } from "./shot-list";
import { answer, CTX, LINES, PRODUCTS } from "./shot-list.fixture";
import {
  freeSettle,
  makeableNow,
  outdatedReasons,
  readyToMake,
  stagingStatus,
} from "./staging-status";
import { applyLivePlan, followSeriesModels, newJob, type VideoJob } from "./video-job";

const ROOM = "room";
const NOW = "2026-11-23T10:00:00.000Z";
const CAST = [
  { id: "a", name: "An", photos: 3 },
  { id: "b", name: "Ba", photos: 2 },
];
const WISH: DirectionEntry = { want: "Ấm áp hơn", at: NOW };

function staged(fields: Partial<VideoJob> = {}): VideoJob {
  const { list } = readShotList(answer(), CTX, { motion: true, sound: true });
  const live = buildDirection({
    list,
    recipe: builtinRecipe(AUTO_MODELS),
    cast: CAST,
    products: PRODUCTS,
    placePhotos: 3,
    pace: PACE_OF_VIDEOS_MADE_BEFORE_PACES,
  });
  const job = newJob({
    sessionId: "s",
    seriesId: "r",
    scriptId: "x",
    title: "t",
    lines: LINES,
    useEnvironment: true,
    placeId: ROOM,
    models: AUTO_MODELS,
    now: NOW,
  });
  return {
    ...applyLivePlan(job, live),
    status: "idle",
    productIds: ["p"],
    stagedDirection: [],
    ...fields,
  };
}

const script = (fields: Partial<Script> = {}): Script => ({
  id: "x",
  title: "t",
  hook: "",
  lines: LINES,
  productIds: ["p"],
  staging: "",
  status: "ready",
  brief: { kind: "topic", targetSec: 45 },
  mark: null,
  pinned: false,
  deletedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...fields,
});

const reworded = (text: string) => LINES.map((l, i) => (i === 1 ? { ...l, text } : l));

describe("whether a staging still fits its script", () => {
  it("is current while nothing changed, even if only spacing or empty lines differ", () => {
    const job = staged();
    expect(stagingStatus(job, script(), ROOM)).toBe("ready");
    const spaced = [
      ...LINES.map((l) => ({ ...l, text: ` ${l.text} ` })),
      { characterId: null, speaker: "?", text: "" },
    ];
    expect(stagingStatus(job, script({ lines: spaced }), ROOM)).toBe("ready");
  });

  it("names each change on its own", () => {
    const job = staged();
    expect(outdatedReasons(job, script({ lines: reworded("Ừ, ngồi đi.") }), ROOM)).toEqual([
      "words",
    ]);
    expect(outdatedReasons(job, script({ productIds: ["q"] }), ROOM)).toEqual(["product"]);
    expect(outdatedReasons({ ...job, direction: [WISH] }, script(), ROOM)).toEqual(["wishes"]);
  });

  it("is current again once a change is undone, without staging again", () => {
    const job = staged({ direction: [WISH], stagedDirection: [WISH] });
    expect(stagingStatus(job, script({ lines: reworded("Ừ, ngồi đi.") }), ROOM)).toBe("outdated");
    expect(stagingStatus(job, script(), ROOM)).toBe("ready");
    expect(stagingStatus({ ...job, direction: [] }, script(), ROOM)).toBe("outdated");
    expect(stagingStatus({ ...job, direction: [{ ...WISH, at: "later" }] }, script(), ROOM)).toBe(
      "ready",
    );
  });

  it("does not hold an older saved job to products or wishes it never recorded", () => {
    const old = staged({
      productIds: undefined,
      stagedDirection: undefined,
      direction: [WISH],
    });
    expect(outdatedReasons(old, script({ productIds: ["q"] }), ROOM)).toEqual([]);
  });

  it("stays current when the series' models change", () => {
    const other = followSeriesModels(staged(), {
      image: "nano-banana-pro",
      speech: "minimax-h3-max",
      motion: "minimax-h3-max",
    });
    expect(other.models?.speech).toBe("minimax-h3-max");
    expect(outdatedReasons(other, script(), ROOM)).toEqual([]);
    expect(readyToMake(other, script(), ROOM)).toBe(true);
  });

  it("never calls a video that has started out of date", () => {
    const running = staged({ status: "running" });
    const changed = script({ lines: reworded("Ừ, ngồi đi."), productIds: [] });
    expect(stagingStatus(running, changed, ROOM)).toBe("started");
    expect(outdatedReasons(running, changed, ROOM)).toEqual([]);
  });

  it("only counts a staging as running when someone asked for it", () => {
    const empty = newJob({
      sessionId: "s",
      seriesId: "r",
      scriptId: "x",
      title: "t",
      lines: LINES,
      useEnvironment: true,
      models: AUTO_MODELS,
      now: NOW,
    });
    const idle: VideoJob = { ...empty, status: "idle" };
    expect(stagingStatus(null, script(), ROOM)).toBe("none");
    expect(stagingStatus(idle, script(), ROOM)).toBe("none");
    expect(stagingStatus({ ...idle, planning: true }, script(), ROOM)).toBe("staging");
    expect(stagingStatus({ ...idle, status: "failed" }, script(), ROOM)).toBe("failed");
    expect(stagingStatus(staged(), script({ status: "writing" }), ROOM)).toBe("none");
  });

  it("does not count a staging made while the series had no place", () => {
    const placeless = staged({ useEnvironment: false });
    expect(stagingStatus(placeless, script(), ROOM)).toBe("none");
    expect(readyToMake(placeless, script(), ROOM)).toBe(false);
    expect(batchToMake([placeless, staged()]).count).toBe(1);
    expect(outdatedReasons(placeless, script({ productIds: ["q"] }), ROOM)).toEqual([]);

    const started = staged({ useEnvironment: false, status: "stopped" });
    expect(stagingStatus(started, script(), ROOM)).toBe("started");
    expect(readyToMake(started, script(), ROOM)).toBe(true);
  });

  it("can never be made from an outdated or missing staging", () => {
    expect(readyToMake(staged(), script(), ROOM)).toBe(true);
    expect(readyToMake(staged(), script({ productIds: ["q"] }), ROOM)).toBe(false);
    expect(readyToMake(staged({ plan: undefined }), script(), ROOM)).toBe(false);
    expect(readyToMake(staged({ planning: true }), script(), ROOM)).toBe(false);
  });
});

describe("a staging and the series' place", () => {
  it("is out of date once the series moves to another place, and current again when it moves back", () => {
    const job = staged();
    expect(outdatedReasons(job, script(), "garden")).toEqual(["place"]);
    expect(stagingStatus(job, script(), "garden")).toBe("outdated");
    expect(readyToMake(job, script(), "garden")).toBe(false);
    expect(stagingStatus(job, script(), ROOM)).toBe("ready");
  });

  it("cannot be made once the series has lost its place", () => {
    expect(outdatedReasons(staged(), script(), null)).toEqual(["place"]);
    expect(readyToMake(staged(), script(), null)).toBe(false);
  });

  it("never stops a started video that keeps its own place", () => {
    for (const status of ["stopped", "running", "done"] as const) {
      const started = staged({ status });
      expect(stagingStatus(started, script(), "garden")).toBe("started");
      expect(outdatedReasons(started, script(), "garden")).toEqual([]);
      expect(readyToMake(started, script(), "garden")).toBe(true);
    }
  });
});

describe("a started video that can be made now", () => {
  const withRoom = [{ id: ROOM, images: [{ id: "r1" }] as never }];

  it("needs its own place only while a still is left to draw", () => {
    const stopped = staged({ status: "stopped" });
    expect(makeableNow(stopped, script(), "garden", [])).toBe(false);
    expect(makeableNow(stopped, script(), "garden", withRoom)).toBe(true);
    const allStills = {
      ...stopped,
      frames: stopped.frames.map((f) => ({ ...f, file: `${f.id}.png` })),
    };
    expect(makeableNow(allStills, script(), "garden", [])).toBe(true);
  });
});

describe("settling what a change allows for free", () => {
  it("removes the staging of a deleted script", () => {
    expect(freeSettle(staged(), undefined).step).toBe("remove");
    expect(freeSettle(staged(), script({ deletedAt: NOW })).step).toBe("remove");
  });

  it("stops a running staging made for words that changed or a script that is gone", () => {
    const planning = staged({ plan: undefined, planning: true });
    expect(freeSettle(planning, script()).abort).toBe(false);
    expect(freeSettle(planning, script({ lines: reworded("Ừ.") })).abort).toBe(true);
    expect(freeSettle(planning, undefined).abort).toBe(true);
  });

  it("follows a product in code, and otherwise keeps the old staging", () => {
    expect(freeSettle(staged(), script({ productIds: ["q"] })).step).toBe("product");
    expect(freeSettle(staged(), script({ lines: reworded("Ừ.") })).step).toBe("keep");
    expect(freeSettle(staged(), script()).step).toBe("keep");
  });

  it("leaves a video that has started alone", () => {
    const started = staged({ status: "stopped" });
    expect(freeSettle(started, undefined).step).toBe("keep");
    expect(freeSettle(started, script({ productIds: ["q"] })).step).toBe("keep");
  });
});
