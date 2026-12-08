import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AVAILABLE_FORMATS } from "../shared/formats";
import type { Workspace } from "../shared/ipc";
import { canBeRead } from "../shared/speech-reading";
import { presentStarterIds, STARTER_IDS, startersToAdd } from "../shared/starters";
import { pinnedVoiceChoice } from "../shared/voice-takes";
import { importStarters } from "./starter-import";

const BUNDLED = join(__dirname, "../../resources/starters/starters.vfsetup");
const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((f) => rm(f, { recursive: true, force: true })));
});

const emptyWorkspace = (): Workspace => ({ version: 1, series: [], sessions: [], assets: [] });

describe("bundled starters", () => {
  it("import into an empty library as three characters with a voice and four places, each with a picture on disk", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importStarters({ file: BUNDLED, dataDir, ws, kinds: ["character", "environment"] });

    expect(presentStarterIds(ws.assets, "character")).toEqual(STARTER_IDS.character);
    expect(presentStarterIds(ws.assets, "environment")).toEqual(STARTER_IDS.environment);
    expect(ws.assets).toHaveLength(7);
    expect(ws.series).toEqual([]);
    for (const asset of ws.assets) {
      expect(asset.images).toHaveLength(1);
      await access(join(dataDir, "assets", asset.id, asset.images[0]?.file ?? ""));
      if (asset.kind === "character") {
        expect(asset.voiceSample).toBeTruthy();
        await access(join(dataDir, "voices", asset.voiceSample ?? ""));
      }
    }
  });

  it("are free: no starter voice take carries a cost", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importStarters({ file: BUNDLED, dataDir, ws, kinds: ["character"] });
    const takes = ws.assets.flatMap((a) => a.voiceTakes ?? []);
    expect(takes.length).toBeGreaterThan(0);
    for (const take of takes) {
      expect(take.costUsd).toBeUndefined();
      expect(take.costBilled).toBeUndefined();
    }
  });

  it("bring only the asked kind when a library button adds them", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importStarters({ file: BUNDLED, dataDir, ws, kinds: ["environment"] });

    expect(presentStarterIds(ws.assets, "environment")).toEqual(STARTER_IDS.environment);
    expect(presentStarterIds(ws.assets, "character")).toEqual([]);
  });

  it("hold every character and place a format pre-selects", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importStarters({ file: BUNDLED, dataDir, ws, kinds: ["character", "environment"] });
    const characters = presentStarterIds(ws.assets, "character");
    const places = presentStarterIds(ws.assets, "environment");
    for (const format of AVAILABLE_FORMATS) {
      expect(format.starterCast.length).toBeGreaterThanOrEqual(format.cast.min);
      expect(characters).toEqual(expect.arrayContaining([...format.starterCast]));
      expect(places).toContain(format.starterPlace);
    }
  });

  it("read the narration of a format whose speaker is never on screen", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importStarters({ file: BUNDLED, dataDir, ws, kinds: ["character", "environment"] });
    const narrators = AVAILABLE_FORMATS.filter((f) => f.speakerUnseen).flatMap(
      (f) => f.starterCast,
    );
    expect(narrators.length).toBeGreaterThan(0);
    for (const id of narrators) {
      const starter = ws.assets.find((a) => a.id === id);
      const voice = starter && pinnedVoiceChoice(starter, "", {});
      expect(voice && canBeRead(voice)).toBe(true);
    }
  });
});

describe("starters adding themselves", () => {
  const never = { character: false, environment: false };
  const character = { kind: "character" as const };
  const place = { kind: "environment" as const };

  it("happens for each kind the library has none of and never had the starters of", () => {
    expect(startersToAdd({ force: false, assets: [], addedBefore: never })).toEqual([
      "character",
      "environment",
    ]);
    expect(startersToAdd({ force: false, assets: [character], addedBefore: never })).toEqual([
      "environment",
    ]);
    expect(startersToAdd({ force: false, assets: [place], addedBefore: never })).toEqual([
      "character",
    ]);
  });

  it("brings characters after the starter places were added, and places after the characters", () => {
    expect(
      startersToAdd({
        force: false,
        assets: [place],
        addedBefore: { ...never, environment: true },
      }),
    ).toEqual(["character"]);
    expect(
      startersToAdd({ force: false, assets: [], addedBefore: { ...never, character: true } }),
    ).toEqual(["environment"]);
  });

  it("never brings back starters the operator deleted", () => {
    expect(
      startersToAdd({
        force: false,
        assets: [],
        addedBefore: { character: true, environment: true },
      }),
    ).toEqual([]);
  });

  it("brings the asked kind when the operator asks", () => {
    expect(
      startersToAdd({
        force: true,
        kind: "environment",
        assets: [place],
        addedBefore: { character: true, environment: true },
      }),
    ).toEqual(["environment"]);
  });
});
