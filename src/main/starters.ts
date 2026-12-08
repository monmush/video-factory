import { access } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { presentStarterIds, type StarterKind, startersAddThemselves } from "../shared/starters";
import { dataDir } from "./paths";
import { readSettings, writeSettings } from "./settings";
import { importSetup } from "./setup-file";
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

async function startersWanted(force: boolean): Promise<boolean> {
  if (force) return true;
  const characters = (await getWorkspace()).assets.filter((a) => a.kind === "character").length;
  return startersAddThemselves(characters, readSettings().starterCharactersAdded);
}

export async function addStarters({
  force,
  kind,
}: {
  force: boolean;
  kind?: StarterKind;
}): Promise<string[]> {
  if (await startersWanted(force)) {
    const file = startersFile();
    if (await isThere(file)) {
      await mutate((ws) => importSetup({ file, dataDir: dataDir(), ws, onlyKind: kind }));
      await writeSettings({ starterCharactersAdded: true });
    } else if (force) {
      throw new Error(STARTERS_MISSING);
    }
  }
  const { assets } = await getWorkspace();
  return [...presentStarterIds(assets, "character"), ...presentStarterIds(assets, "environment")];
}
