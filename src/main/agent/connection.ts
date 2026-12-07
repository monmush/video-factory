import { readFileSync, rmSync } from "node:fs";
import { chmod, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app } from "electron";
import { type Door, isDoor } from "../../agent-bridge/proof";

export const CONNECTION_FILE = "connection.json";
export const TOOLS_FILE = "tools.json";

const CLAIM_FILE = "claim.lock";
const CLAIM_STALE_MS = 30_000;
const CLAIM_WAIT_MS = 10_000;
const CLAIM_RETRY_MS = 200;

export const connectionDir = () =>
  join(app.getPath("appData"), app.isPackaged ? "M5 Studio Agent" : "M5 Studio Agent (dev)");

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

async function takeClaim(path: string): Promise<boolean> {
  const until = Date.now() + CLAIM_WAIT_MS;
  for (;;) {
    try {
      await (await open(path, "wx", 0o600)).close();
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const since = await stat(path).then(
      (s) => Date.now() - s.mtimeMs,
      () => 0,
    );
    if (since > CLAIM_STALE_MS) await rm(path, { force: true });
    else if (Date.now() > until) return false;
    else await delay(CLAIM_RETRY_MS);
  }
}

export async function withFolderClaim<T>(work: () => Promise<T>): Promise<T | null> {
  const path = join(await privateDir(), CLAIM_FILE);
  if (!(await takeClaim(path))) return null;
  try {
    return await work();
  } finally {
    await rm(path, { force: true });
  }
}

export const writeConnection = (connection: Door) => writePrivate(CONNECTION_FILE, connection);

export const writeToolList = (list: unknown) => writePrivate(TOOLS_FILE, list);

export function removeConnection(token: string) {
  if (readConnection()?.token !== token) return;
  rmSync(join(connectionDir(), CONNECTION_FILE), { force: true });
}
