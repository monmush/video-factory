import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Asset } from "../../shared/ipc";
import { productPhotoFiles } from "../../shared/product-photos";
import { assetDir } from "../media";
import { mutate } from "../store";
import { askClaudeToLook, parseJsonObject, textAiMode } from "../text-ai";
import { logUsage } from "../usage";

const SYSTEM =
  "You look at product photos for a video production. Answer with one JSON object only.";

const SIZE_NOTE_MAX = 300;

const question = (product: Pick<Asset, "name" | "description">) =>
  [
    `The images are photos of one product, "${product.name}". They may show it more than once, open and closed, from different angles: it is always the same product.`,
    `Its description (it may be in Vietnamese): ${product.description.trim() || "none"}.`,
    "A person, a hand or any other object in a photo is there only to show how big the product is.",
    'If a photo shows the product next to a hand, a person or an object whose size is commonly known, or the description states its measurements, write one English sentence comparing the product\'s real size to an adult hand or body, for example "about as wide as two adult hands side by side, as tall as a thumb is long". Otherwise answer null; never guess.',
    'Answer: {"size": "one English sentence" or null}',
  ].join("\n");

export const photoSetOf = (product: Pick<Asset, "images" | "description">) =>
  createHash("sha256")
    .update(JSON.stringify([productPhotoFiles(product), product.description.trim()]))
    .digest("hex")
    .slice(0, 16);

const cleanNote = (raw: unknown) => {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  return text ? text.slice(0, SIZE_NOTE_MAX) : null;
};

async function saveNote(productId: string, text: string | null, photos: string) {
  await mutate((ws) => {
    const product = ws.assets.find((a) => a.id === productId);
    if (product) product.sizeNote = { text, photos };
  });
}

export async function productSizeNote(product: Asset, sessionId: string): Promise<string | null> {
  const photos = photoSetOf(product);
  if (product.sizeNote?.photos === photos) return product.sizeNote.text;
  const files = productPhotoFiles(product);
  if (textAiMode() !== "claude-code" || !files.length) return null;
  try {
    const answer = await askClaudeToLook({
      system: SYSTEM,
      prompt: question(product),
      imagePaths: files.map((file) => join(assetDir(product.id), file)),
      maxImageSide: 768,
      model: "sonnet",
      effort: "low",
      timeoutMs: 90_000,
    });
    await logUsage({
      provider: "claude-code",
      purpose: "product-size-note",
      sessionId,
      notionalCostUsd: answer.notionalCostUsd,
      durationMs: answer.durationMs,
    });
    const text = cleanNote(parseJsonObject<{ size?: unknown }>(answer.text).size);
    await saveNote(product.id, text, photos);
    return text;
  } catch (error) {
    console.warn("[video] product size note skipped:", (error as Error).message);
    return null;
  }
}
