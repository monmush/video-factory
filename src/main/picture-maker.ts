import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeImage } from "electron";
import { calculated, type PixelSize, type ResultCost } from "../shared/cost/rates";
import { type MadePicture, mediaUrl, type PictureMade } from "../shared/ipc";
import {
  DEFAULT_PICTURE_MODEL,
  type PictureModelId,
  type PictureShape,
  picturePriceUsd,
  pictureRequest,
  REFERENCE_MAX_SIDE,
} from "../shared/picture-models";
import {
  cleanPictureText,
  type PictureChange,
  type PictureKind,
  picturePrompt,
} from "../shared/picture-prompt";
import { stageFromUrl } from "./angles";
import { falCall } from "./fal";
import { uploadImages } from "./fal-upload";
import { stagingDir } from "./media";
import { falClient, providerMode } from "./providers";

const PURPOSE = "asset-picture";
const DOWNLOAD_ATTEMPTS = 3;
const FIXTURE_PICTURE_MS = 4000;
const FIXTURE_DARKEST_GREY = 0x60;
const FIXTURE_GREY_RANGE = 0x80;
const OPAQUE = 0xff;
const FIXTURE_SIZE: Readonly<Record<PictureShape, PixelSize>> = {
  "9:16": { width: 576, height: 1024 },
  "1:1": { width: 768, height: 768 },
  "16:9": { width: 1024, height: 576 },
};

export interface PictureOrder {
  kind: PictureKind;
  text: string;
  name: string;
  model: PictureModelId | null;
  shape: PictureShape;
  change: PictureChange | null;
  referencePath: string | null;
}

function referenceSize(path: string): PixelSize {
  const image = nativeImage.createFromPath(path);
  if (image.isEmpty()) throw new Error("Không đọc được ảnh mẫu");
  return image.getSize();
}

function placeholderPng(shape: PictureShape): Buffer {
  const { width, height } = FIXTURE_SIZE[shape];
  const grey = FIXTURE_DARKEST_GREY + Math.floor(Math.random() * FIXTURE_GREY_RANGE);
  const pixels = Buffer.alloc(width * height * 4, Buffer.from([grey, grey, grey, OPAQUE]));
  return nativeImage.createFromBitmap(pixels, { width, height }).toPNG();
}

async function makeFixture(order: PictureOrder): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, FIXTURE_PICTURE_MS));
  const file = `${randomUUID()}.png`;
  const png = order.referencePath
    ? nativeImage.createFromPath(order.referencePath).toPNG()
    : placeholderPng(order.shape);
  await writeFile(join(stagingDir(), file), png);
  return file;
}

interface PaidPicture {
  url: string;
  cost: ResultCost;
}

const paidNotDelivered = new Map<string, PaidPicture>();

const orderKey = (order: PictureOrder, model: PictureModelId, prompt: string) =>
  JSON.stringify([order.kind, model, order.shape, order.referencePath, prompt]);

async function deliver(
  key: string,
  paid: PaidPicture,
): Promise<{ file: string; cost: ResultCost }> {
  paidNotDelivered.set(key, paid);
  const file = await stagePaidPicture(paid.url);
  paidNotDelivered.delete(key);
  return { file, cost: paid.cost };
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
  order: PictureOrder,
  model: PictureModelId,
  prompt: string,
  usd: number,
): Promise<{ file: string; cost: ResultCost }> {
  const key = orderKey(order, model, prompt);
  const paid = paidNotDelivered.get(key);
  if (paid) return deliver(key, paid);
  const fal = await falClient();
  const [referenceUrl] = order.referencePath
    ? await uploadImages(fal, [order.referencePath], REFERENCE_MAX_SIDE)
    : [];
  const request = pictureRequest(model, order.shape, prompt, referenceUrl);
  const { data, cost } = await falCall<{ images?: { url: string }[] }>(
    fal,
    request.endpoint,
    request.input,
    {
      purpose: PURPOSE,
      assetKind: order.kind,
      pictureModel: model,
      shape: order.shape,
      fromReference: Boolean(referenceUrl),
      change: order.change,
      cost: () => usd,
      costIsEstimate: true,
    },
  );
  const imageUrl = data.images?.[0]?.url;
  if (!imageUrl) throw new Error("Mô hình không trả về ảnh");
  return deliver(key, { url: imageUrl, cost });
}

export async function makePicture(order: PictureOrder): Promise<MadePicture> {
  const text = cleanPictureText(order.text);
  const fromReference = order.referencePath !== null;
  if (!fromReference && !text) throw new Error("Chưa có mô tả");
  const model = order.model ?? DEFAULT_PICTURE_MODEL;
  const reference = order.referencePath ? referenceSize(order.referencePath) : undefined;
  const usd = picturePriceUsd(model, order.shape, reference);
  const prompt = picturePrompt({
    kind: order.kind,
    name: order.name,
    text,
    shape: order.shape,
    fromReference,
    change: fromReference ? order.change : null,
  });
  await mkdir(stagingDir(), { recursive: true });
  const result =
    providerMode() === "fixture"
      ? { file: await makeFixture(order), cost: calculated(usd) }
      : await makeWithFal(order, model, prompt, usd);
  const made: PictureMade = {
    model,
    shape: order.shape,
    costUsd: result.cost.usd,
    ...(result.cost.billed ? { costBilled: true } : {}),
    at: new Date().toISOString(),
  };
  return { made, image: { id: result.file, url: mediaUrl.staged(result.file) } };
}
