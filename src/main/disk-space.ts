import { statfs } from "node:fs/promises";
import { roomShortfall } from "../shared/disk-room";
import { dataDir } from "./paths";

export async function freeBytes(): Promise<number | null> {
  try {
    const disk = await statfs(dataDir());
    return disk.bavail * disk.bsize;
  } catch {
    return null;
  }
}

export async function assertRoomFor(videos: number): Promise<void> {
  const free = await freeBytes();
  if (free === null) return;
  const shortfall = roomShortfall(free, videos);
  if (shortfall) throw new Error(shortfall);
}
