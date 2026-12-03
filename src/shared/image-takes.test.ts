import { describe, expect, it } from "vitest";
import { cleanImageTakes, versionInUse, withoutVersion, withVersionInUse } from "./image-takes";
import type { ImageTake } from "./ipc";

const file = (n: string) =>
  `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}.png`;

const take = (name: string, patch: Partial<ImageTake> = {}): ImageTake => ({
  file: file(name),
  model: "gpt-image",
  shape: "9:16",
  prompt: "Phòng khách",
  fromReference: false,
  at: "2026-12-03T10:00:00.000Z",
  ...patch,
});

describe("cleanImageTakes", () => {
  it("keeps valid versions in order, dropping bad names, unknown models or shapes and repeats", () => {
    const kept = cleanImageTakes([
      take("a", { costUsd: 0.05 }),
      take("b", { file: "../secret.png" }),
      take("c", { model: "dall-e" as never }),
      take("d", { shape: "4:3" as never }),
      take("e", { fromReference: true }),
      take("a", { prompt: "again" }),
      "nonsense",
    ]);
    expect(kept.map((t) => t.file)).toEqual([file("a"), file("e")]);
    expect(kept[0]?.costUsd).toBe(0.05);
    expect(kept[1]?.fromReference).toBe(true);
  });

  it("refuses what an imported file could carry into a prompt or a price", () => {
    const [cleaned] = cleanImageTakes([
      { ...take("a"), prompt: "x".repeat(5000), costUsd: -3, fromReference: "yes" },
    ]);
    expect(cleaned?.prompt.length).toBeLessThanOrEqual(1000);
    expect(cleaned?.costUsd).toBeUndefined();
    expect(cleaned?.fromReference).toBe(false);
    expect(cleanImageTakes([{ ...take("b"), at: "not a date" }])).toEqual([]);
    expect(
      cleanImageTakes([{ ...take("b"), costUsd: Number.POSITIVE_INFINITY }])[0],
    ).not.toHaveProperty("costUsd");
  });
});

type Picture = { key: string; version?: string };
const versionOf = (p: Picture) => p.version;
const upload = (key: string): Picture => ({ key });
const version = (name: string): Picture => ({ key: name, version: file(name) });

describe("withVersionInUse", () => {
  it("puts the new version first in place of the one in use and keeps uploads after it", () => {
    const images = [upload("u1"), version("a"), upload("u2")];
    expect(withVersionInUse(images, version("b"), versionOf)).toEqual([
      version("b"),
      upload("u1"),
      upload("u2"),
    ]);
  });

  it("swaps versions even when the place is full", () => {
    const images = [version("a"), upload("u1"), upload("u2"), upload("u3")];
    expect(withVersionInUse(images, version("b"), versionOf, 4)?.[0]).toEqual(version("b"));
  });

  it("refuses when the pictures are full and none of them is a version", () => {
    const images = ["u1", "u2", "u3", "u4"].map(upload);
    expect(withVersionInUse(images, version("b"), versionOf, 4)).toBeNull();
  });
});

describe("withoutVersion", () => {
  it("takes the version in use out of the pictures and puts no other in use", () => {
    const takes = [take("a"), take("b")];
    const images = [version("a"), upload("u1")];
    const left = withoutVersion(takes, images, file("a"), versionOf);
    expect(left.takes).toEqual([take("b")]);
    expect(left.images).toEqual([upload("u1")]);
    expect(versionInUse(left.images, versionOf)).toBeNull();
  });

  it("leaves the pictures alone when a version not in use is removed", () => {
    const images = [version("a"), upload("u1")];
    const left = withoutVersion([take("a"), take("b")], images, file("b"), versionOf);
    expect(left.images).toEqual(images);
    expect(versionInUse(left.images, versionOf)).toBe(file("a"));
  });
});
