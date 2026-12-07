import { readFileSync, rmSync } from "node:fs";
import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";

export const CONNECTION_FILE = "connection.json";
export const TOOLS_FILE = "tools.json";

export interface Connection {
  port: number;
  token: string;
  pid: number;
}

export const connectionDir = () =>
  join(app.getPath("appData"), app.isPackaged ? "M5 Studio Agent" : "M5 Studio Agent (dev)");

async function writePrivate(name: string, value: unknown) {
  const dir = connectionDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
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

function readConnection(): Connection | null {
  try {
    return JSON.parse(readFileSync(join(connectionDir(), CONNECTION_FILE), "utf8")) as Connection;
  } catch {
    return null;
  }
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function heldByAnotherCopy(): boolean {
  const current = readConnection();
  return Boolean(current && current.pid !== process.pid && isRunning(current.pid));
}

export const writeConnection = (connection: Connection) =>
  writePrivate(CONNECTION_FILE, connection);

export const writeToolList = (list: unknown) => writePrivate(TOOLS_FILE, list);

export function removeConnection(token: string) {
  if (readConnection()?.token !== token) return;
  rmSync(join(connectionDir(), CONNECTION_FILE), { force: true });
}
