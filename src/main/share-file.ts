import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

async function cloneOnMac(from: string, to: string): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    await run("/bin/cp", ["-c", from, to]);
    return true;
  } catch {
    return false;
  }
}

export async function shareFile(from: string, to: string): Promise<void> {
  await rm(to, { force: true });
  if (await cloneOnMac(from, to)) return;
  await copyFile(from, to, constants.COPYFILE_FICLONE);
}
