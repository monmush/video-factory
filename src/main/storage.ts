import { createHash, randomBytes } from "node:crypto";
import { createReadStream, type Dirent, lstatSync, renameSync } from "node:fs";
import { lstat, readdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { formatBytes } from "../shared/disk-room";
import type { StorageUsage } from "../shared/ipc";
import { freeBytes } from "./disk-space";
import { dataDir, dataFile, removeStaleTmp, voicesDir, writeJsonAtomic } from "./paths";
import { shareFile } from "./share-file";
import {
  type FileFacts,
  isOldLeftover,
  orphanLookFiles,
  sameSizeGroups,
  sharePlans,
  stillBeingWritten,
  worthSharing,
} from "./storage-rules";
import { treeSize } from "./tree-size";
import { readLook } from "./video/look";
import { makingVideosInSeries, packArchivedVideos, trimFinishedVideos } from "./video/runner";

const STORAGE_FILE = "storage.json";

interface Found extends FileFacts {
  mtimeMs: number;
  inode: number;
}

interface Tally {
  count: number;
  bytes: number;
}

const mediaRoot = () => join(dataDir(), "media");
const assetsRoot = () => join(dataDir(), "assets");

const entriesOf = (dir: string): Promise<Dirent[]> =>
  readdir(dir, { withFileTypes: true }).catch(() => []);

const foldersIn = async (dir: string) =>
  (await entriesOf(dir)).filter((e) => e.isDirectory()).map((e) => join(dir, e.name));

const filesIn = async (dir: string) =>
  (await entriesOf(dir)).filter((e) => e.isFile()).map((e) => join(dir, e.name));

async function found(path: string): Promise<Found | null> {
  const info = await lstat(path).catch(() => null);
  if (!info?.isFile()) return null;
  return {
    path,
    size: info.size,
    mtimeMs: info.mtimeMs,
    inode: info.ino,
    changedMs: Math.max(info.mtimeMs, info.ctimeMs),
  };
}

async function foundIn(dir: string): Promise<Found[]> {
  const files = await Promise.all((await filesIn(dir)).map(found));
  return files.filter((f): f is Found => f !== null);
}

async function removeCounted(files: readonly Found[]): Promise<Tally> {
  for (const file of files) await rm(file.path, { force: true });
  return { count: files.length, bytes: files.reduce((n, f) => n + f.size, 0) };
}

const added = (a: Tally, b: Tally): Tally => ({
  count: a.count + b.count,
  bytes: a.bytes + b.bytes,
});

async function trimVideos(): Promise<Tally> {
  const trimmed = await trimFinishedVideos();
  return { count: trimmed.videos, bytes: trimmed.bytes };
}

async function packVideos(): Promise<Tally> {
  const packed = await packArchivedVideos();
  return { count: packed.videos, bytes: packed.bytes };
}

async function removeStaleTmpEverywhere(): Promise<void> {
  const series = await foldersIn(mediaRoot());
  const inSeries = (await Promise.all(series.map(foldersIn))).flat();
  const assets = await foldersIn(assetsRoot());
  for (const dir of [dataDir(), ...assets, ...series, ...inSeries]) await removeStaleTmp(dir);
}

async function removeOldLeftovers(): Promise<Tally> {
  const now = Date.now();
  const places: ["assets" | "voices", string][] = [
    ...(await foldersIn(assetsRoot())).map((dir): ["assets", string] => ["assets", dir]),
    ["voices", voicesDir()],
  ];
  let tally: Tally = { count: 0, bytes: 0 };
  for (const [place, dir] of places) {
    const old = (await foundIn(dir)).filter((f) =>
      isOldLeftover(place, basename(f.path), f.changedMs, now),
    );
    tally = added(tally, await removeCounted(old));
  }
  return tally;
}

async function removeLeftovers(): Promise<Tally> {
  await removeStaleTmpEverywhere();
  return removeOldLeftovers();
}

async function removeLookOrphans(): Promise<Tally> {
  let tally: Tally = { count: 0, bytes: 0 };
  for (const series of await foldersIn(mediaRoot())) {
    if (makingVideosInSeries(basename(series))) continue;
    const look = await readLook(basename(series)).catch(() => null);
    if (!Array.isArray(look?.stills)) continue;
    const stills = look.stills.map((s) => s.file);
    const files = (await foundIn(join(series, "_look"))).map((f) => ({
      ...f,
      name: basename(f.path),
    }));
    tally = added(tally, await removeCounted(orphanLookFiles(files, stills, Date.now())));
  }
  return tally;
}

async function mediaFilesUnder(dir: string): Promise<Found[]> {
  const files: Found[] = [];
  for (const entry of await entriesOf(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await mediaFilesUnder(path)));
    else if (entry.isFile()) {
      const file = await found(path);
      if (file) files.push(file);
    }
  }
  return files;
}

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("error", reject)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")));
  });
}

async function readStorageState(): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(dataFile(STORAGE_FILE), "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function untouchedNow(file: Found): boolean {
  const now = lstatSync(file.path, { throwIfNoEntry: false });
  return Boolean(
    now?.isFile() &&
      now.ino === file.inode &&
      now.size === file.size &&
      now.mtimeMs === file.mtimeMs,
  );
}

function replacedIfUntouched(source: Found, target: Found, clone: string): boolean {
  if (!untouchedNow(source) || !untouchedNow(target)) return false;
  renameSync(clone, target.path);
  return true;
}

async function sharedInto(source: Found, target: Found): Promise<boolean> {
  const clone = `${target.path}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    await shareFile(source.path, clone);
    if (replacedIfUntouched(source, target, clone)) return true;
  } catch (error) {
    console.error(`[storage] could not share ${target.path}`, error);
  }
  await rm(clone, { force: true });
  return false;
}

interface Shared extends Tally {
  missed: number;
}

const NOTHING_SHARED: Shared = { count: 0, bytes: 0, missed: 0 };

const sharedTogether = (a: Shared, b: Shared): Shared => ({
  ...added(a, b),
  missed: a.missed + b.missed,
});

async function hashedGroup(group: readonly Found[]) {
  const hashed: { path: string; hash: string }[] = [];
  for (const file of group) {
    const hash = await sha256(file.path).catch(() => null);
    if (hash) hashed.push({ path: file.path, hash });
    await nextTurn();
  }
  return hashed;
}

async function shareGroup(group: readonly Found[]): Promise<Shared> {
  const byPath = new Map(group.map((f) => [f.path, f]));
  const hashed = await hashedGroup(group);
  let shared: Shared = { ...NOTHING_SHARED, missed: group.length - hashed.length };
  for (const plan of sharePlans(hashed)) {
    const source = byPath.get(plan.source);
    for (const target of plan.targets.map((p) => byPath.get(p))) {
      if (!source || !target) continue;
      const done = await sharedInto(source, target);
      shared = sharedTogether(shared, {
        count: done ? 1 : 0,
        bytes: done ? target.size : 0,
        missed: done ? 0 : 1,
      });
      await nextTurn();
    }
  }
  return shared;
}

async function shareDuplicates(): Promise<Tally> {
  const state = await readStorageState();
  if (state?.duplicatesSharedAt) return { count: 0, bytes: 0 };
  const now = Date.now();
  const candidates = [
    ...(await mediaFilesUnder(mediaRoot())),
    ...(await mediaFilesUnder(assetsRoot())),
  ].filter((f) => worthSharing(basename(f.path), f));
  const atRest = candidates.filter((f) => !stillBeingWritten(f, now));
  let shared: Shared = { ...NOTHING_SHARED, missed: candidates.length - atRest.length };
  for (const group of sameSizeGroups(atRest)) {
    shared = sharedTogether(shared, await shareGroup(group));
  }
  if (shared.missed === 0) {
    await writeJsonAtomic(dataFile(STORAGE_FILE), {
      ...state,
      duplicatesSharedAt: new Date().toISOString(),
    });
  }
  return { count: shared.count, bytes: shared.bytes };
}

async function step(name: string, work: () => Promise<Tally>): Promise<string> {
  try {
    const tally = await work();
    return `${name} ${tally.count} (${formatBytes(tally.bytes)})`;
  } catch (error) {
    console.error(`[storage] ${name} failed`, error);
    return `${name} failed`;
  }
}

async function tidyOnce(): Promise<void> {
  const steps = [
    await step("trimmed videos", trimVideos),
    await step("packed videos", packVideos),
    await step("leftovers", removeLeftovers),
    await step("look orphans", removeLookOrphans),
    await step("shared duplicates", shareDuplicates),
  ];
  console.log(`[storage] ${steps.join(", ")}`);
}

let tidying: Promise<void> | null = null;

export function tidyStorage(): Promise<void> {
  tidying ??= tidyOnce().finally(() => {
    tidying = null;
  });
  return tidying;
}

async function sizesOfSeriesFolders(): Promise<{ videos: number; material: number }> {
  let videos = 0;
  let material = 0;
  for (const series of await foldersIn(mediaRoot())) {
    for (const folder of await foldersIn(series)) {
      const size = await treeSize(folder);
      if (basename(folder).startsWith("_")) material += size;
      else videos += size;
    }
  }
  return { videos, material };
}

export async function storageUsage(): Promise<StorageUsage> {
  const { videos, material } = await sizesOfSeriesFolders();
  const library = (await treeSize(assetsRoot())) + (await treeSize(voicesDir()));
  return { videos, material, library, free: await freeBytes() };
}
