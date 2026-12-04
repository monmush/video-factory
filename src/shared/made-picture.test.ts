import { describe, expect, it } from "vitest";
import type { Asset } from "./ipc";
import { cleanMade, type SavedPictures, withMadePictures } from "./made-picture";

const at = "2026-12-03T10:00:00.000Z";
const file = (n: string) =>
  `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}.png`;

const place = (patch: Partial<SavedPictures>): SavedPictures => ({
  id: "p",
  kind: "environment",
  name: "Bếp",
  handle: "bep",
  description: "",
  images: [],
  createdAt: at,
  updatedAt: at,
  ...patch,
});

describe("withMadePictures", () => {
  it("keeps the version that was in use as a picture with its model and cost, and drops the rest", () => {
    const take = (name: string, cost: number) => ({
      file: file(name),
      model: "flux-3",
      shape: "9:16",
      prompt: "Bếp",
      fromReference: false,
      costUsd: cost,
      costBilled: true,
      at,
    });
    const loaded: Asset = withMadePictures(
      place({
        images: [
          { id: "1", file: file("a"), origin: "ai" },
          { id: "2", file: "upload.jpg", origin: "upload" },
        ],
        imageTakes: [take("a", 0.07), take("b", 0.05)],
      }),
    );
    expect(loaded).not.toHaveProperty("imageTakes");
    expect(loaded.images).toEqual([
      {
        id: "1",
        file: file("a"),
        origin: "ai",
        made: { model: "flux-3", shape: "9:16", costUsd: 0.07, costBilled: true, at },
      },
      { id: "2", file: "upload.jpg", origin: "upload" },
    ]);
  });

  it("keeps the model and cost of a made picture that sits under a cleaned one", () => {
    const loaded = withMadePictures(
      place({
        images: [{ id: "1", file: "cleaned.png", origin: "ai", original: { file: file("a") } }],
        imageTakes: [
          { file: file("a"), model: "flux-3", shape: "9:16", costUsd: 0.07, costBilled: true, at },
        ],
      }),
    );
    expect(loaded.images[0]?.made).toBeUndefined();
    expect(loaded.images[0]?.original?.made).toEqual({
      model: "flux-3",
      shape: "9:16",
      costUsd: 0.07,
      costBilled: true,
      at,
    });
  });

  it("loads old versions it cannot read, and pictures without any, without failing", () => {
    const loaded = withMadePictures(
      place({ images: [{ id: "1", file: file("a") }], imageTakes: "nonsense" }),
    );
    expect(loaded.images).toEqual([{ id: "1", file: file("a") }]);
  });
});

describe("cleanMade", () => {
  it("refuses what an imported file could carry into a price", () => {
    expect(cleanMade({ model: "dall-e", shape: "9:16", at })).toBeUndefined();
    expect(cleanMade({ model: "flux-3", shape: "4:3", at })).toBeUndefined();
    const made = cleanMade({ model: "flux-3", shape: "1:1", at, costUsd: -3, costBilled: "yes" });
    expect(made).toEqual({ model: "flux-3", shape: "1:1", at });
  });
});
