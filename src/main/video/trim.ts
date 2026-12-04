import { rmSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { VideoJob } from "../../shared/video-job";
import { packedEntries, spentEntries } from "../../shared/video-storage";
import { treeSize } from "../tree-size";

const keepsWorkFiles = () => process.env.HYAN_KEEP_WORK_FILES === "1";

async function removeEntries(folder: string, names: readonly string[], unchanged: () => boolean) {
  let bytes = 0;
  for (const name of names) bytes += await treeSize(join(folder, name));
  if (!unchanged()) return 0;
  for (const name of names) rmSync(join(folder, name), { recursive: true, force: true });
  return bytes;
}

const entriesOf = (folder: string) => readdir(folder).catch(() => [] as string[]);

export async function removePackedEntries(
  folder: string,
  job: VideoJob,
  unchanged: () => boolean,
): Promise<number> {
  return removeEntries(folder, packedEntries(job, await entriesOf(folder)), unchanged);
}

export async function trimVideoFolder(
  folder: string,
  job: VideoJob,
  unchanged: () => boolean,
): Promise<number> {
  if (keepsWorkFiles()) return 0;
  return removeEntries(folder, spentEntries(job, await entriesOf(folder)), unchanged);
}
