import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { shareFile } from "./share-file";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "share-file-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it("replaces an existing destination with the source's content", async () => {
  const from = join(dir, "from.mp4");
  const to = join(dir, "to.mp4");
  await writeFile(from, "source");
  await writeFile(to, "old destination");
  await shareFile(from, to);
  expect(await readFile(to, "utf8")).toBe("source");
});

it("leaves the source unchanged when the copy is written to", async () => {
  const from = join(dir, "from.mp4");
  const to = join(dir, "to.mp4");
  await writeFile(from, "source");
  await shareFile(from, to);
  await writeFile(to, "changed copy");
  expect(await readFile(from, "utf8")).toBe("source");
});
