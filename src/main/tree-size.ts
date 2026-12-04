import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function treeSize(path: string): Promise<number> {
  const info = await lstat(path).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const entries = await readdir(path).catch(() => [] as string[]);
  let total = 0;
  for (const entry of entries) total += await treeSize(join(path, entry));
  return total;
}
