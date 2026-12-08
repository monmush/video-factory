import type { Workspace } from "../shared/ipc";
import { freeStarter, type StarterKind } from "../shared/starters";
import { importSetup, type SetupImport } from "./setup-file";

export async function importStarters(input: {
  file: string;
  dataDir: string;
  ws: Workspace;
  kinds: readonly StarterKind[];
}): Promise<SetupImport> {
  const before = new Set(input.ws.assets.map((a) => a.id));
  const result = await importSetup({
    file: input.file,
    dataDir: input.dataDir,
    ws: input.ws,
    onlyKind: input.kinds.length === 1 ? input.kinds[0] : undefined,
  });
  input.ws.assets = input.ws.assets.map((a) => (before.has(a.id) ? a : freeStarter(a)));
  return result;
}
