import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AVAILABLE_FORMATS } from "../shared/formats";
import type { Workspace } from "../shared/ipc";
import { canBeRead } from "../shared/speech-reading";
import { presentStarterIds, STARTER_IDS, startersAddThemselves } from "../shared/starters";
import { pinnedVoiceChoice } from "../shared/voice-takes";
import { importSetup } from "./setup-file";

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
    await importSetup({ file: BUNDLED, dataDir, ws });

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

  it("bring only the asked kind when a library button adds them", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importSetup({ file: BUNDLED, dataDir, ws, onlyKind: "environment" });

    expect(presentStarterIds(ws.assets, "environment")).toEqual(STARTER_IDS.environment);
    expect(presentStarterIds(ws.assets, "character")).toEqual([]);
  });

  it("hold every character and place a format pre-selects", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "starters-"));
    folders.push(dataDir);
    const ws = emptyWorkspace();
    await importSetup({ file: BUNDLED, dataDir, ws });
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
    await importSetup({ file: BUNDLED, dataDir, ws });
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
  it("happens only for a library with no character that never had the starters", () => {
    expect(startersAddThemselves(0, false)).toBe(true);
    expect(startersAddThemselves(0, true)).toBe(false);
    expect(startersAddThemselves(2, false)).toBe(false);
  });
});
