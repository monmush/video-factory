import { access } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { presentStarterIds, type StarterKind, startersToAdd } from "../shared/starters";
import { dataDir } from "./paths";
import { readSettings, writeSettings } from "./settings";
import { importStarters } from "./starter-import";
import { getWorkspace, mutate } from "./store";

const STARTERS_MISSING = "Không tìm thấy mục mẫu trong ứng dụng. Hãy cài lại ứng dụng.";

export function startersFile(): string {
  const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources");
  return join(resources, "starters", "starters.vfsetup");
}

const isThere = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

export async function addStarters({
  force,
  kind,
}: {
  force: boolean;
  kind?: StarterKind;
}): Promise<string[]> {
  const settings = readSettings();
  const kinds = startersToAdd({
    force,
    kind,
    assets: (await getWorkspace()).assets,
    addedBefore: {
      character: settings.starterCharactersAdded,
      environment: settings.starterPlacesAdded,
    },
  });
  if (kinds.length) {
    const file = startersFile();
    if (await isThere(file)) {
      await mutate((ws) => importStarters({ file, dataDir: dataDir(), ws, kinds }));
      await writeSettings({
        ...(kinds.includes("character") ? { starterCharactersAdded: true } : {}),
        ...(kinds.includes("environment") ? { starterPlacesAdded: true } : {}),
      });
    } else if (force) {
      throw new Error(STARTERS_MISSING);
    }
  }
  const { assets } = await getWorkspace();
  return [...presentStarterIds(assets, "character"), ...presentStarterIds(assets, "environment")];
}
