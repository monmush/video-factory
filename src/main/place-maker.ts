import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeImage } from "electron";
import { calculated, type PixelSize, type ResultCost } from "../shared/cost/rates";
import { type ImageTake, type MadePlacePicture, mediaUrl } from "../shared/ipc";
import {
  DEFAULT_PLACE_MODEL,
  type PlaceModelId,
  type PlaceShape,
  placePictureUsd,
  placeRequest,
  REFERENCE_MAX_SIDE,
} from "../shared/place-models";
import { cleanPlaceText, placePrompt } from "../shared/place-prompt";
import { stageFromUrl } from "./angles";
import { falCall } from "./fal";
import { uploadImages } from "./fal-upload";
import { stagingDir } from "./media";
import { falClient, providerMode } from "./providers";

const PURPOSE = "place-picture";
const DOWNLOAD_ATTEMPTS = 3;
const FIXTURE_PLACE_MS = 4000;
const FIXTURE_DARKEST_GREY = 0x60;
const FIXTURE_GREY_RANGE = 0x80;
const OPAQUE = 0xff;
const FIXTURE_SIZE: Readonly<Record<PlaceShape, PixelSize>> = {
  "9:16": { width: 576, height: 1024 },
};

export interface PlacePictureOrder {
  text: string;
  name: string;
  model: PlaceModelId | null;
  shape: PlaceShape;
  referencePath: string | null;
}

function referenceSize(path: string): PixelSize {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) throw new Error("Không đọc được ảnh mẫu");
  return image.getSize();
}

function placeholderPng(shape: PlaceShape): Buffer {
  const { width, height } = FIXTURE_SIZE[shape];
  const grey = FIXTURE_DARKEST_GREY + Math.floor(Math.random() * FIXTURE_GREY_RANGE);
  const pixels = Buffer.alloc(width * height * 4, Buffer.from([grey, grey, grey, OPAQUE]));
  return nativeImage.createFromBitmap(pixels, { width, height }).toPNG();
}

async function makeFixture(order: PlacePictureOrder): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, FIXTURE_PLACE_MS));
  const file = `${randomUUID()}.png`;
  const png = order.referencePath
    ? nativeImage.createFromPath(order.referencePath).toPNG()
    : placeholderPng(order.shape);
  await writeFile(join(stagingDir(), file), png);
  return file;
}

async function stagePaidPicture(url: string): Promise<string> {
  let failure: unknown;
  for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      return await stageFromUrl(url);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

async function makeWithFal(
  order: PlacePictureOrder,
  model: PlaceModelId,
  prompt: string,
  usd: number,
): Promise<{ file: string; cost: ResultCost }> {
  const fal = await falClient();
  const [referenceUrl] = order.referencePath
    ? await uploadImages(fal, [order.referencePath], REFERENCE_MAX_SIDE)
    : [];
  const request = placeRequest(model, order.shape, prompt, referenceUrl);
  const { data, cost } = await falCall<{ images?: { url: string }[] }>(
    fal,
    request.endpoint,
    request.input,
    {
      purpose: PURPOSE,
      placeModel: model,
      fromReference: Boolean(referenceUrl),
      cost: () => usd,
      costIsEstimate: true,
    },
  );
  const imageUrl = data.images?.[0]?.url;
  if (!imageUrl) throw new Error("Mô hình không trả về ảnh");
  return { file: await stagePaidPicture(imageUrl), cost };
}

export async function makePlacePicture(order: PlacePictureOrder): Promise<MadePlacePicture> {
  const text = cleanPlaceText(order.text);
  const fromReference = order.referencePath !== null;
  if (!fromReference && !text) throw new Error("Chưa có mô tả bối cảnh");
  const model = order.model ?? DEFAULT_PLACE_MODEL;
  const reference = order.referencePath ? referenceSize(order.referencePath) : undefined;
  const usd = placePictureUsd(model, order.shape, reference);
  const prompt = placePrompt({ name: order.name, text, fromReference });
  await mkdir(stagingDir(), { recursive: true });
  const made =
    providerMode() === "fixture"
      ? { file: await makeFixture(order), cost: calculated(usd) }
      : await makeWithFal(order, model, prompt, usd);
  const take: ImageTake = {
    file: made.file,
    model,
    shape: order.shape,
    prompt: text,
    fromReference,
    costUsd: made.cost.usd,
    ...(made.cost.billed ? { costBilled: true } : {}),
    at: new Date().toISOString(),
  };
  return { take, image: { id: made.file, url: mediaUrl.staged(made.file) } };
}
