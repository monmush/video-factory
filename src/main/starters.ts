import { access } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { presentStarterIds, startersAddThemselves } from "../shared/starters";
import { dataDir } from "./paths";
import { readSettings, writeSettings } from "./settings";
import { importSetup } from "./setup-file";
import { getWorkspace, mutate } from "./store";

const STARTERS_MISSING = "Không tìm thấy nhân vật mẫu trong ứng dụng. Hãy cài lại ứng dụng.";

export function starterCharactersFile(): string {
  const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources");
  return join(resources, "starters", "characters.vfsetup");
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

export async function addStarterCharacters({ force }: { force: boolean }): Promise<string[]> {
  if (await startersWanted(force)) {
    const file = starterCharactersFile();
    if (await isThere(file)) {
      await mutate((ws) => importSetup({ file, dataDir: dataDir(), ws }));
      await writeSettings({ starterCharactersAdded: true });
    } else if (force) {
      throw new Error(STARTERS_MISSING);
    }
  }
  return presentStarterIds((await getWorkspace()).assets);
}
