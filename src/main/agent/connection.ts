import { readFileSync, rmSync } from "node:fs";
import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { type Door, isDoor } from "../../agent-bridge/proof";
import { withClaim } from "./folder-claim";

export const CONNECTION_FILE = "connection.json";
export const TOOLS_FILE = "tools.json";

const CLAIM_FILE = "claim.lock";

export const connectionDir = () =>
  app.isPackaged
    ? join(app.getPath("appData"), "M5 Studio Agent")
    : process.env.HYAN_AGENT_DIR || join(app.getPath("appData"), "M5 Studio Agent (dev)");

async function privateDir() {
  const dir = connectionDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
  return dir;
}

async function writePrivate(name: string, value: unknown) {
  const dir = await privateDir();
  const path = join(dir, name);
  const tmp = `${path}.${process.pid}.tmp`;
  const file = await open(tmp, "w", 0o600);
  try {
    await file.writeFile(`${JSON.stringify(value)}\n`, "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

export function readConnection(): Door | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(connectionDir(), CONNECTION_FILE), "utf8"));
    return isDoor(value) ? value : null;
  } catch {
    return null;
  }
}

export async function withFolderClaim<T>(
  work: () => Promise<T>,
  stillWanted: () => Promise<boolean>,
): Promise<T | null> {
  return withClaim(join(await privateDir(), CLAIM_FILE), work, stillWanted);
}

export const writeConnection = (connection: Door) => writePrivate(CONNECTION_FILE, connection);

export const writeToolList = (list: unknown) => writePrivate(TOOLS_FILE, list);

export function removeConnection(token: string) {
  if (readConnection()?.token !== token) return;
  rmSync(join(connectionDir(), CONNECTION_FILE), { force: true });
}
