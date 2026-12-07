import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DATA_COPY_FILE, DATA_COPY_FORMAT, DATA_COPY_VERSION } from "../shared/data-copy";
import { placed, plannedJob, running, spoken, withStills } from "../shared/job.fixture";
import { resumesOnStart, type VideoJob } from "../shared/video-job";
import { dataCopyManifestIn, dataCopySize, exportDataCopy, importDataCopy } from "./data-copy-file";
import { writeStoredZip } from "./stored-zip";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((f) => rm(f, { recursive: true, force: true })));
});

async function tempFolder() {
  const folder = await mkdtemp(join(tmpdir(), "data-copy-"));
  folders.push(folder);
  return folder;
}

const JOB_PATH = "media/series/session/videos/script/job.json";

const jobInFlight = (): VideoJob => {
  const job = running(placed(spoken(withStills(plannedJob()))));
  return {
    ...job,
    shots: job.shots.map((s) =>
      s.index === 1 ? { ...s, state: "rendering" as const, requestId: "r1" } : s,
    ),
  };
};

const travelling: Record<string, string | Buffer> = {
  "workspace.json": '{"series":[]}',
  "usage.jsonl": '{"cost":1}\n',
  "media/series/session/videos/script/final-r1.mp4": randomBytes(300_000),
  "media/series/session/board.json": "{}",
  "assets/asset/ảnh.png": randomBytes(5_000),
  "voices/v1.mp3": randomBytes(2_000),
  "logs/main.log": "started\n",
  "activity/2026-12.jsonl": "{}\n",
};

const stayingHome: Record<string, string> = {
  "secrets.json": '{"fal":"encrypted"}',
  "storage.json": '{"shared":[]}',
  "Cache/Cache_Data/data_0": "browser cache",
  "claude-chat/session.json": "{}",
  "media/series/.DS_Store": "finder",
  "voices/v2.abc.download": "half",
};

async function writeTree(root: string, files: Record<string, string | Buffer>) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, ...path.split("/"));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
}

async function treeOf(root: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await treeOf(root, path)));
    else found.push(path);
  }
  return found.sort();
}

async function userDataFolder() {
  const dataDir = join(await tempFolder(), "data");
  await writeTree(dataDir, {
    ...travelling,
    ...stayingHome,
    "settings.json": JSON.stringify({ theme: "dark", saveFolder: "/Users/khanh/Videos" }),
    [JOB_PATH]: JSON.stringify(jobInFlight()),
  });
  return dataDir;
}

describe("a full copy of the data", () => {
  it("opens elsewhere with every record and picture, and never the key or the caches", async () => {
    const dataDir = await userDataFolder();
    const destination = join(await tempFolder(), "Downloads");
    const file = await exportDataCopy({
      dataDir,
      destination,
      appVersion: "0.2.0",
      install: "install-1",
      now: new Date(2026, 11, 7, 9, 5),
    });
    expect(file).toBe(join(destination, "toan-bo-du-lieu-2026-12-07-0905.vfdata"));

    const manifest = await dataCopyManifestIn(file);
    expect(manifest).toMatchObject({ install: "install-1", ...(await dataCopySize(dataDir)) });

    const targetDir = join(await tempFolder(), "profile");
    await importDataCopy({ file, targetDir });
    expect(await treeOf(targetDir)).toEqual(
      [...Object.keys(travelling), "settings.json", JOB_PATH].sort(),
    );
    for (const [path, content] of Object.entries(travelling)) {
      expect((await readFile(join(targetDir, path))).equals(Buffer.from(content))).toBe(true);
    }
  });

  it("stops videos that were being made and forgets the other Mac's save folder", async () => {
    const dataDir = await userDataFolder();
    const file = await exportDataCopy({
      dataDir,
      destination: await tempFolder(),
      appVersion: "0.2.0",
      install: "install-1",
    });
    const targetDir = join(await tempFolder(), "profile");
    await importDataCopy({ file, targetDir });
    const job = JSON.parse(await readFile(join(targetDir, JOB_PATH), "utf8")) as VideoJob;
    expect(resumesOnStart(job)).toBe(false);
    const settings = JSON.parse(await readFile(join(targetDir, "settings.json"), "utf8"));
    expect(settings).toEqual({ theme: "dark", saveFolder: null });
  });

  it("writes nothing outside the copy rules from a crafted file", async () => {
    const folder = await tempFolder();
    const file = join(folder, "crafted.vfdata");
    const manifest = {
      format: DATA_COPY_FORMAT,
      version: DATA_COPY_VERSION,
      createdAt: new Date().toISOString(),
      appVersion: "0.2.0",
      install: "x",
      platform: "darwin",
      arch: "arm64",
      files: 1,
      bytes: 1,
    };
    const text = (value: string) => Buffer.from(value);
    await writeStoredZip(file, [
      { path: DATA_COPY_FILE, bytes: text(JSON.stringify(manifest)) },
      { path: "secrets.json", bytes: text("stolen key") },
      { path: "Cache/evil", bytes: text("x") },
      { path: "media/../../escaped.json", bytes: text("x") },
      { path: "workspace.json", bytes: text("{}") },
    ]);
    const targetDir = join(folder, "profile");
    await importDataCopy({ file, targetDir });
    expect(await treeOf(targetDir)).toEqual(["workspace.json"]);
    expect(await readdir(folder)).toEqual(["crafted.vfdata", "profile"]);
  });

  it("refuses a setup file without leaving a folder behind", async () => {
    const folder = await tempFolder();
    const file = join(folder, "setup.vfsetup");
    await writeStoredZip(file, [{ path: "share.json", bytes: Buffer.from("{}") }]);
    expect(await dataCopyManifestIn(file)).toBeNull();
    const targetDir = join(folder, "profile");
    await expect(importDataCopy({ file, targetDir })).rejects.toThrow("Tệp không hợp lệ.");
    expect(await readdir(folder)).toEqual(["setup.vfsetup"]);
  });
});
