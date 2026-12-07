import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { openStoredZip, writeStoredZip, type ZipWriteOptions } from "./stored-zip";

const run = promisify(execFile);

function systemHasUnzip(): boolean {
  try {
    execFileSync("unzip", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((f) => rm(f, { recursive: true, force: true })));
});

async function tempFolder() {
  const folder = await mkdtemp(join(tmpdir(), "stored-zip-"));
  folders.push(folder);
  return folder;
}

function bytesWithSignatures(size: number): Buffer {
  const bytes = randomBytes(size);
  for (let at = 0; at + 8 < size; at += 65_537) {
    bytes.write("PK\x03\x04", at, "latin1");
    bytes.write("PK\x07\x08", at + 4, "latin1");
  }
  return bytes;
}

async function zipOf(folder: string, files: Record<string, Buffer>, options: ZipWriteOptions = {}) {
  const sources = await Promise.all(
    Object.entries(files).map(async ([path, bytes], index) => {
      const file = join(folder, `source-${index}`);
      await writeFile(file, bytes);
      return { path, file };
    }),
  );
  const target = join(folder, "out.zip");
  await writeStoredZip(target, sources, options);
  return target;
}

const ZIP64_EVERYWHERE: ZipWriteOptions = { zip64Above: 3 };

const sampleFiles = (): Record<string, Buffer> => ({
  "share.json": Buffer.from('{"hello":"xin chào"}'),
  "media/series/_material/clip.mp4": bytesWithSignatures(3 * 1024 * 1024 + 17),
  "assets/a/ảnh nhân vật.png": randomBytes(1000),
  "logs/two.txt": Buffer.from("ok"),
  "voices/empty.mp3": Buffer.alloc(0),
});

async function expectReadsBack(folder: string, archive: string, files: Record<string, Buffer>) {
  const zip = await openStoredZip(archive);
  try {
    expect(zip.entries.map((e) => e.path).sort()).toEqual(Object.keys(files).sort());
    for (const [index, entry] of zip.entries.entries()) {
      const target = join(folder, `extracted-${index}`);
      await zip.extract(entry, target);
      expect((await readFile(target)).equals(files[entry.path] as Buffer)).toBe(true);
    }
  } finally {
    await zip.close();
  }
}

async function filesUnder(root: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await filesUnder(root, path)));
    else found.push(path);
  }
  return found;
}

describe("stored zip", () => {
  it("extracts every file byte for byte, including large binary and UTF-8 paths", async () => {
    const folder = await tempFolder();
    const files = sampleFiles();
    const archive = await zipOf(folder, files);
    await expectReadsBack(folder, archive, files);
    const zip = await openStoredZip(archive);
    try {
      expect(await zip.readText("share.json")).toBe('{"hello":"xin chào"}');
    } finally {
      await zip.close();
    }
  });

  it("reads back an archive whose sizes, offsets and count all take the zip64 form", async () => {
    const folder = await tempFolder();
    const files = sampleFiles();
    await expectReadsBack(folder, await zipOf(folder, files, ZIP64_EVERYWHERE), files);
  });

  it("leaves out a file that disappeared before it was written", async () => {
    const folder = await tempFolder();
    const kept = join(folder, "kept.bin");
    await writeFile(kept, "still here");
    const target = join(folder, "out.zip");
    await writeStoredZip(target, [
      { path: "gone.bin", file: join(folder, "gone.bin") },
      { path: "kept.bin", file: kept },
    ]);
    const zip = await openStoredZip(target);
    try {
      expect(zip.entries.map((e) => e.path)).toEqual(["kept.bin"]);
      expect(await zip.readText("kept.bin")).toBe("still here");
    } finally {
      await zip.close();
    }
  });

  it("never overwrites an existing file and leaves no partial file behind", async () => {
    const folder = await tempFolder();
    const target = join(folder, "out.zip");
    await writeFile(target, "earlier export");
    await expect(
      writeStoredZip(target, [{ path: "a.txt", bytes: Buffer.from("a") }]),
    ).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(target, "utf8")).toBe("earlier export");
    expect(await readdir(folder)).toEqual(["out.zip"]);
  });

  it.skipIf(!systemHasUnzip()).each([
    ["a normal archive", {}],
    ["a zip64 archive", ZIP64_EVERYWHERE],
  ] as const)("writes %s that the system unzip extracts intact", async (_, options) => {
    const folder = await tempFolder();
    const files = sampleFiles();
    const archive = await zipOf(folder, files, options);
    await run("unzip", ["-tq", archive]);
    const out = join(folder, "unzipped");
    await run("unzip", ["-q", archive, "-d", out]);
    expect((await filesUnder(out)).sort()).toEqual(Object.keys(files).sort());
    for (const [path, bytes] of Object.entries(files)) {
      expect((await readFile(join(out, path))).equals(bytes)).toBe(true);
    }
  });

  it("rejects a file that is not a zip", async () => {
    const folder = await tempFolder();
    const file = join(folder, "not.vfsetup");
    await writeFile(file, "PK\x03\x04 just some text that looks like a zip start".repeat(10));
    await expect(openStoredZip(file)).rejects.toThrow("Tệp không hợp lệ.");
  });

  it("rejects a truncated zip instead of returning part of it", async () => {
    const folder = await tempFolder();
    const archive = await zipOf(folder, {
      "a.bin": randomBytes(200_000),
      "b.bin": randomBytes(200_000),
    });
    await truncate(archive, 300_000);
    await expect(openStoredZip(archive)).rejects.toThrow("Tệp không hợp lệ.");
  });
});
