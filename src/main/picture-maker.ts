import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
import { falCall, falCollect, ResultRejected } from "./fal";
import { uploadImages } from "./fal-upload";
import { stagingDir } from "./media";
import { duringBlockingPaidCall } from "./paid-calls";
import { falClient, providerMode } from "./providers";

const PURPOSE = "asset-picture";
const DOWNLOAD_ATTEMPTS = 3;
const RETRIES_OF_ONE_PAID_REQUEST = 3;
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

interface Undelivered {
  endpoint: string;
  requestId: string;
  retries: number;
  paid?: PaidPicture;
}

type Delivered = { file: string; cost: ResultCost };

const undelivered = new Map<string, Undelivered>();
const delivering = new Map<string, Promise<Delivered>>();

async function orderKey(order: PictureOrder, model: PictureModelId, prompt: string) {
  const reference = order.referencePath
    ? createHash("sha256")
        .update(await readFile(order.referencePath))
        .digest("hex")
    : null;
  return JSON.stringify([order.kind, model, order.shape, reference, prompt]);
}

function countRetry(key: string, error: unknown) {
  const known = undelivered.get(key);
  if (!known) return;
  if (error instanceof ResultRejected || known.retries + 1 >= RETRIES_OF_ONE_PAID_REQUEST) {
    undelivered.delete(key);
    return;
  }
  undelivered.set(key, { ...known, retries: known.retries + 1 });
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

async function paidPicture(
  key: string,
  order: PictureOrder,
  model: PictureModelId,
  prompt: string,
  usd: number,
): Promise<PaidPicture> {
  const known = undelivered.get(key);
  if (known?.paid) return known.paid;
  const fal = await falClient();
  const log = {
    purpose: PURPOSE,
    assetKind: order.kind,
    pictureModel: model,
    shape: order.shape,
    fromReference: order.referencePath !== null,
    change: order.change,
    cost: () => usd,
    costIsEstimate: true,
  };
  type Answer = { images?: { url: string }[] };
  const collectKnown = (request: Undelivered) =>
    falCollect<Answer>(fal, request.endpoint, request.requestId, log);
  const orderNew = async () => {
    const [referenceUrl] = order.referencePath
      ? await uploadImages(fal, [order.referencePath], REFERENCE_MAX_SIDE)
      : [];
    const request = pictureRequest(model, order.shape, prompt, referenceUrl);
    return falCall<Answer>(fal, request.endpoint, request.input, log, (requestId) =>
      undelivered.set(key, { endpoint: request.endpoint, requestId, retries: 0 }),
    );
  };
  const { data, cost } = await (known ? collectKnown(known) : orderNew());
  const url = data.images?.[0]?.url;
  const request = undelivered.get(key);
  if (!url || !request) {
    undelivered.delete(key);
    throw new Error("Mô hình không trả về ảnh");
  }
  const paid = { url, cost };
  undelivered.set(key, { ...request, paid });
  return paid;
}

async function payAndDeliver(
  key: string,
  order: PictureOrder,
  model: PictureModelId,
  prompt: string,
  usd: number,
): Promise<Delivered> {
  try {
    const paid = await paidPicture(key, order, model, prompt, usd);
    const file = await stagePaidPicture(paid.url);
    undelivered.delete(key);
    return { file, cost: paid.cost };
  } catch (error) {
    countRetry(key, error);
    throw error;
  }
}

async function makeWithFal(
  order: PictureOrder,
  model: PictureModelId,
  prompt: string,
  usd: number,
): Promise<Delivered> {
  const key = await orderKey(order, model, prompt);
  const running = delivering.get(key);
  if (running) return running;
  const work = duringBlockingPaidCall(() => payAndDeliver(key, order, model, prompt, usd)).finally(
    () => delivering.delete(key),
  );
  delivering.set(key, work);
  return work;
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
