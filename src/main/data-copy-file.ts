import { lstat, mkdir, readdir, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  belongsInDataCopy,
  copyDecision,
  copyRoomShortfall,
  DATA_COPY_EXTENSION,
  DATA_COPY_FILE,
  DATA_COPY_FOLDERS,
  DATA_COPY_FORMAT,
  DATA_COPY_VERSION,
  type DataCopyManifest,
  parseDataCopyManifest,
} from "../shared/data-copy";
import { stepsOut, stoppedWithNothingInFlight } from "../shared/paid-work";
import { INVALID_SHARE_MESSAGE } from "../shared/setup-share";
import { migrateJob, resumesOnStart } from "../shared/video-job";
import { childPath } from "./safe-path";
import { InvalidZipError, openStoredZip, type StoredZip, writeStoredZip } from "./stored-zip";
import { dateStamp } from "./zip-file";

export type CopyProgress = (done: number, total: number) => void;

interface CopiedFile {
  path: string;
  file: string;
  size: number;
}

interface DataFolderContents {
  files: CopiedFile[];
  skipped: number;
}

const sizeOf = (file: string) =>
  lstat(file).then(
    (info) => (info.isFile() ? info.size : null),
    () => null,
  );

async function contentsOf(dataDir: string): Promise<DataFolderContents> {
  const found: DataFolderContents = { files: [], skipped: 0 };
  const visit = async (parts: string[]) => {
    const folder = join(dataDir, ...parts);
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = [...parts, entry.name].join("/");
      if (entry.isDirectory()) {
        if (parts.length > 0 || DATA_COPY_FOLDERS.has(entry.name)) {
          await visit([...parts, entry.name]);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const decision = copyDecision(path);
      if (decision === "unsafe-name") found.skipped++;
      if (decision !== "copy") continue;
      const file = join(folder, entry.name);
      const size = await sizeOf(file);
      if (size !== null) found.files.push({ path, file, size });
    }
  };
  await visit([]);
  return found;
}

const totalOf = (files: readonly CopiedFile[]) => files.reduce((sum, f) => sum + f.size, 0);

export async function dataCopySize(dataDir: string): Promise<{ files: number; bytes: number }> {
  const { files } = await contentsOf(dataDir);
  return { files: files.length, bytes: totalOf(files) };
}

async function assertRoom(folder: string, bytes: number, purpose: "export" | "open") {
  const disk = await statfs(folder).catch(() => null);
  if (!disk) return;
  const shortfall = copyRoomShortfall(disk.bavail * disk.bsize, bytes, purpose);
  if (shortfall) throw new Error(shortfall);
}

const copyFileName = (now: Date, attempt: number) =>
  `toan-bo-du-lieu-${dateStamp(now)}${attempt > 1 ? `-${attempt}` : ""}.${DATA_COPY_EXTENSION}`;

const jsonBytes = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");

export async function exportDataCopy(input: {
  dataDir: string;
  destination: string;
  appVersion: string;
  install: string;
  onProgress?: CopyProgress;
  now?: Date;
}): Promise<string> {
  const now = input.now ?? new Date();
  const { files, skipped } = await contentsOf(input.dataDir);
  const bytes = totalOf(files);
  const manifest: DataCopyManifest = {
    format: DATA_COPY_FORMAT,
    version: DATA_COPY_VERSION,
    createdAt: now.toISOString(),
    appVersion: input.appVersion,
    install: input.install,
    platform: process.platform,
    arch: process.arch,
    files: files.length,
    bytes,
    skipped,
  };
  const manifestBytes = jsonBytes(manifest);
  const total = manifestBytes.length + bytes;
  await mkdir(input.destination, { recursive: true });
  await assertRoom(input.destination, total, "export");
  const sources = [{ path: DATA_COPY_FILE, bytes: manifestBytes }, ...files];
  const onProgress = (written: number) => input.onProgress?.(Math.min(written, total), total);
  for (let attempt = 1; ; attempt++) {
    const target = join(input.destination, copyFileName(now, attempt));
    try {
      await writeStoredZip(target, sources, { onProgress });
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

async function openCopy(file: string): Promise<StoredZip> {
  return openStoredZip(file).catch((error) => {
    throw error instanceof InvalidZipError ? error : new Error(INVALID_SHARE_MESSAGE);
  });
}

async function readManifest(zip: StoredZip): Promise<DataCopyManifest> {
  const text = await zip.readText(DATA_COPY_FILE);
  if (text === null) throw new Error(INVALID_SHARE_MESSAGE);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(INVALID_SHARE_MESSAGE);
  }
  return parseDataCopyManifest(raw);
}

export async function dataCopyManifestIn(file: string): Promise<DataCopyManifest | null> {
  const zip = await openCopy(file);
  try {
    if (!zip.entries.some((entry) => entry.path === DATA_COPY_FILE)) return null;
    return await readManifest(zip);
  } finally {
    await zip.close();
  }
}

const JOB_FILE = "job.json";
const SETTINGS_FILE = "settings.json";

async function subfolders(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory()).map((e) => join(folder, e.name));
}

async function jobFiles(dataDir: string): Promise<string[]> {
  const found: string[] = [];
  for (const series of await subfolders(join(dataDir, "media"))) {
    for (const session of await subfolders(series)) {
      for (const script of await subfolders(join(session, "videos"))) {
        found.push(join(script, JOB_FILE));
      }
    }
  }
  return found;
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

async function stopVideosInFlight(dataDir: string, now: string) {
  for (const file of await jobFiles(dataDir)) {
    const raw = await readJson(file);
    if (raw === undefined) continue;
    const job = migrateJob(raw);
    if (!resumesOnStart(job) && stepsOut(job).length === 0) continue;
    await writeFile(file, jsonBytes(stoppedWithNothingInFlight(job, now)));
  }
}

async function forgetSaveFolder(dataDir: string) {
  const file = join(dataDir, SETTINGS_FILE);
  const settings = await readJson(file);
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return;
  await writeFile(file, jsonBytes({ ...settings, saveFolder: null }));
}

async function makeSafeToOpen(dataDir: string, now: Date) {
  await stopVideosInFlight(dataDir, now.toISOString());
  await forgetSaveFolder(dataDir);
}

async function extractAllowed(zip: StoredZip, targetDir: string, onProgress?: CopyProgress) {
  const entries = zip.entries.filter((entry) => belongsInDataCopy(entry.path));
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  await assertRoom(targetDir, total, "open");
  let done = 0;
  onProgress?.(done, total);
  for (const entry of entries) {
    const target = childPath(targetDir, ...entry.path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await zip.extract(entry, target);
    done += entry.size;
    onProgress?.(done, total);
  }
}

export async function importDataCopy(input: {
  file: string;
  targetDir: string;
  onProgress?: CopyProgress;
  now?: Date;
}): Promise<DataCopyManifest> {
  const zip = await openCopy(input.file);
  try {
    const manifest = await readManifest(zip);
    await mkdir(dirname(input.targetDir), { recursive: true });
    await mkdir(input.targetDir);
    try {
      await extractAllowed(zip, input.targetDir, input.onProgress);
      await makeSafeToOpen(input.targetDir, input.now ?? new Date());
    } catch (error) {
      await rm(input.targetDir, { recursive: true, force: true });
      throw error;
    }
    return manifest;
  } finally {
    await zip.close();
  }
}
