import { randomUUID } from "node:crypto";
import { copyFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { app } from "electron";
import type { ClipRates } from "../../shared/cost/clip-rates";
import { frameUsd, shotEstimateUsd } from "../../shared/cost/estimate";
import { calculated, type ResultCost } from "../../shared/cost/rates";
import { imageModel, madeByStillEndpoint } from "../../shared/image-models";
import type { Asset } from "../../shared/ipc";
import { placeholderOf, placeholdersIn, readMediaUrl } from "../../shared/live-plan";
import { motionBody, shotModelId } from "../../shared/model-requests";
import { OUTPUT_SIZE } from "../../shared/output-size";
import { productPhotoFile, productPhotoFiles, productPhotos } from "../../shared/product-photos";
import {
  correctionLine,
  PRODUCT_FIDELITY,
  PRODUCT_IN_THE_SCENE,
  PRODUCT_PHOTO_PEOPLE,
  productSizeSentence,
  rejectedAttemptLine,
  withCorrection,
} from "../../shared/prompt-text";
import { type Gaze, type ShotPlan, withoutProducts } from "../../shared/shot-plan";
import {
  frameModelId,
  frameProducts,
  type JobFrame,
  type JobShot,
  liveSeconds,
  stillModelId,
  type VideoJob,
} from "../../shared/video-job";
import { motionSec, motionSide, type VideoModel, videoModel } from "../../shared/video-models";
import {
  type Canceller,
  type CancelOutcome,
  type Fal,
  falCancel,
  falPoll,
  falSubmit,
} from "../fal";
import { uploadImages } from "../fal-upload";
import { assetDir } from "../media";
import { falClient, providerMode } from "../providers";
import { shareFile } from "../share-file";
import { fixtureClip } from "./ffmpeg";
import { fixtureNetwork, fixtureTimesForShot } from "./fixture-net";
import { IDENTITY, NO_PACKAGING, propsLine, widePrompt } from "./scene-prompt";

const isFixture = () => providerMode() === "fixture";
const fixtureMedia = (file: string) => join(app.getAppPath(), "resources/fixtures/video", file);

let falPromise: Promise<Fal> | null = null;
function fal(): Promise<Fal> {
  falPromise ??= falClient().catch((error) => {
    falPromise = null;
    throw error;
  });
  return falPromise;
}

const assetImagePaths = (asset: Asset, max: number) =>
  asset.images.slice(0, max).map((img) => join(assetDir(asset.id), img.file));

export async function coverFrame(character: Asset, dir: string): Promise<string> {
  const cover = character.images[0];
  if (!cover) throw new Error(`${character.name} chưa có ảnh`);
  const file = `frame-${character.id}${extname(cover.file) || ".png"}`;
  await shareFile(join(assetDir(character.id), cover.file), join(dir, file));
  return file;
}

const GAZE: Record<Gaze, string> = {
  frame_right:
    "Their face, eyes and shoulders are turned toward the RIGHT edge of the image (the viewer's right), where the person they are talking to sits just out of frame; seen in three-quarter view, not facing the camera.",
  frame_left:
    "Their face, eyes and shoulders are turned toward the LEFT edge of the image (the viewer's left), where the person they are talking to sits just out of frame; seen in three-quarter view, not facing the camera.",
  camera: "They face the camera with the head turned very slightly to one side.",
};

const NO_OTHER_PACKAGING =
  "No other packaging and no other box, bag, pouch or label with lettering anywhere in the image; the only lettering is what is printed on the product itself.";

const stateAt = (plan: ShotPlan, shot: number) =>
  plan.stateChanges
    .filter((c) => c.fromShot <= shot)
    .map((c) => c.change)
    .join(" ");

export interface FrameInputs {
  plan: ShotPlan;
  place: Asset;
  cast: Map<string, Asset>;
  widePath?: string;
  lookPaths?: Map<string, string>;
  productNames: string[];
  products: Map<string, Asset>;
}

function productPart(shown: Asset[], room: number): { paths: string[]; prompt: string[] } {
  if (!shown.length) return { paths: [], prompt: [] };
  const each = Math.max(1, Math.floor(room / shown.length));
  const paths = shown.flatMap((p) =>
    productPhotoFiles(p)
      .slice(0, each)
      .map((file) => join(assetDir(p.id), file)),
  );
  return {
    paths,
    prompt: [
      `After those, the final ${paths.length} photos show the product${shown.length > 1 ? "s" : ""} ${shown.map((p) => `"${p.name}"`).join(", ")}.`,
      PRODUCT_FIDELITY,
      PRODUCT_PHOTO_PEOPLE,
      PRODUCT_IN_THE_SCENE,
      productSizeSentence(
        null,
        shown.map((p) => ({
          name: p.name,
          sizeNote: p.sizeNote?.text ?? null,
          description: p.description,
        })),
      ),
      NO_OTHER_PACKAGING,
    ],
  };
}

function frameRequest(job: VideoJob, frame: JobFrame, inputs: FrameInputs) {
  const shown = frameProducts(job, frame)
    .map((id) => inputs.products.get(id))
    .filter((p): p is Asset => Boolean(p && productPhotos(p).length));
  const scene = sceneRequest(job, frame, inputs, shown.length > 0);
  const product = productPart(shown, stillModel(job, frame).maxReferences - scene.paths.length);
  return {
    paths: [...scene.paths, ...product.paths],
    prompt: [
      ...scene.prompt.filter((line) => !shown.length || line !== NO_PACKAGING),
      ...product.prompt,
    ],
  };
}

function sceneRequest(job: VideoJob, frame: JobFrame, inputs: FrameInputs, showsProduct: boolean) {
  const { plan, place, cast, productNames } = inputs;
  const visual = (text?: string) =>
    showsProduct ? (text ?? "").trim() : withoutProducts(text ?? "", productNames);
  const placeNotes = place.description.trim()
    ? `Place notes (Vietnamese): ${place.description.trim()}`
    : "";
  if (frame.kind === "wide") {
    const seated = plan.seats.flatMap((seat) => {
      const asset = cast.get(seat.characterId);
      return asset ? [{ asset, side: seat.side }] : [];
    });
    const shot = job.shots.find((s) => s.kind === "wide");
    return {
      paths: [
        ...assetImagePaths(place, 2),
        ...seated.map(
          ({ asset }) =>
            inputs.lookPaths?.get(asset.id) ?? (assetImagePaths(asset, 1)[0] as string),
        ),
      ],
      prompt: widePrompt({
        plan,
        people: seated.map(({ asset, side }) => ({
          name: asset.name,
          side,
          description: asset.description,
        })),
        placePhotos: Math.min(2, place.images.length),
        moment: visual(shot?.visual),
        productNames,
        placeNotes,
      }),
    };
  }
  if (frame.kind === "character") {
    const character = cast.get(frame.characterId ?? "");
    if (!character) throw new Error("Không tìm thấy nhân vật");
    const seat = plan.seats.find((s) => s.characterId === character.id);
    const lone = plan.seats.length < 2;
    return {
      paths: [...assetImagePaths(character, 2), ...(inputs.widePath ? [inputs.widePath] : [])],
      prompt: [
        inputs.widePath
          ? `The first photos show one person; the last photo is the scene, where this person sits on the ${seat?.side === "centre" ? "middle" : (seat?.side ?? "middle")} of the image.`
          : "The photos show one person.",
        "Create a new photorealistic vertical medium close-up, chest up, of exactly this person seated in that same seat of that same scene.",
        IDENTITY,
        GAZE[lone ? "camera" : (seat?.looks ?? "camera")],
        seat?.behind ? `Behind them: ${seat.behind}` : "",
        "Mouth closed, calm natural expression, as if listening before speaking. Hands rest low, away from the face.",
        "Only this one person is in the image. The same light and the same objects as the scene; no duplicated objects or props. No text overlays.",
        NO_PACKAGING,
        character.description.trim()
          ? `Person notes (Vietnamese): ${character.description.trim()}`
          : "",
        placeNotes,
      ],
    };
  }
  if (frame.kind === "product") {
    const shot = job.shots[frame.shot ?? -1];
    const state = stateAt(plan, frame.shot ?? 0);
    return {
      paths: [...(inputs.widePath ? [inputs.widePath] : []), ...assetImagePaths(place, 1)],
      prompt: [
        "The first photos show the scene. Create a new photorealistic vertical close shot of the product inside exactly this scene, same light, materials and objects:",
        visual(shot?.visual) || "the product on the main surface in front of the camera.",
        propsLine(plan, productNames),
        state ? `By now in the scene: ${visual(state)}` : "",
        "No added text, labels or signs.",
        placeNotes,
      ],
    };
  }
  const shot = job.shots[frame.shot ?? -1];
  const state = stateAt(plan, frame.shot ?? 0);
  return {
    paths: [...(inputs.widePath ? [inputs.widePath] : []), ...assetImagePaths(place, 1)],
    prompt: [
      "The photos show the scene. Create a new photorealistic vertical close detail shot inside exactly this scene, same light, materials and objects:",
      visual(shot?.visual),
      "No faces in frame; hands and sleeves may appear, matching the people's clothing in the scene.",
      propsLine(plan, productNames),
      state ? `By now in the scene: ${visual(state)}` : "",
      showsProduct ? "No added text, labels or signs." : "No text, labels or signs.",
      NO_PACKAGING,
      placeNotes,
    ],
  };
}

export class RedoNoLongerWanted extends Error {}

async function stillToBeSent(stillWanted: () => Promise<boolean>) {
  if (!(await stillWanted())) throw new RedoNoLongerWanted("Tự sửa ảnh đã tắt");
}

export async function submitFrame(
  job: VideoJob,
  frame: JobFrame,
  inputs: FrameInputs,
  stillWanted: () => Promise<boolean>,
): Promise<string> {
  if (isFixture()) {
    fixtureNetwork();
    await stillToBeSent(stillWanted);
    return `fixture-${randomUUID()}`;
  }
  const { paths, prompt } = frameRequest(job, frame, inputs);
  prompt.push(rejectedAttemptLine(frame), correctionLine(frame.note));
  const client = await fal();
  const urls = await uploadImages(client, paths);
  const model = stillModel(job, frame);
  await stillToBeSent(stillWanted);
  return falSubmit(
    client,
    model.endpoint,
    model.input(prompt.filter(Boolean).join(" "), urls, "9:16"),
    {
      purpose: "video-frame",
      model: stillModelId(job, frame),
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      frame: frame.id,
      attempt: frame.sending,
    },
    "still",
  );
}

const stillModel = (job: VideoJob, frame: JobFrame) => imageModel(stillModelId(job, frame));

const madeByEndpoint = (job: VideoJob, frame: JobFrame) =>
  frame.endpoint ?? madeByStillEndpoint(frameModelId(job, frame));

export type StepPoll =
  | { state: "pending" }
  | { state: "failed"; message: string; busy?: true; cost?: ResultCost }
  | { state: "done"; url: string; cost: ResultCost; seconds?: number };

const FIXTURE_FRAME_MS = 3000;

export async function pollFrame(job: VideoJob, frame: JobFrame): Promise<StepPoll> {
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = Date.now() - Date.parse(frame.submittedAt ?? new Date().toISOString());
    return elapsed < FIXTURE_FRAME_MS
      ? { state: "pending" }
      : { state: "done", url: "fixture:cover", cost: calculated(frameUsd(job, frame)) };
  }
  const client = await fal();
  const result = await falPoll<{ images?: { url: string }[] }>(
    client,
    madeByEndpoint(job, frame),
    frame.requestId as string,
    {
      purpose: "video-frame",
      cost: () => frameUsd(job, frame),
      sessionId: job.sessionId,
      scriptId: job.scriptId,
    },
  );
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = result.data.images?.[0]?.url;
  if (!url) return { state: "failed", message: "Không nhận được ảnh", cost: result.cost };
  return { state: "done", url, cost: result.cost };
}

const fixtureShotMs = (shot: JobShot) => 5000 + ((shot.index * 7) % 5) * 1000;

const fixtureFailures = (shotNumber: number) =>
  fixtureTimesForShot("HYAN_FIXTURE_FAIL", shotNumber);

const NOTHING_BILLABLE_WAS_SENT: CancelOutcome = "removed";

export async function cancelFrame(
  job: VideoJob,
  frame: JobFrame,
  cancel: Canceller = falCancel,
): Promise<CancelOutcome> {
  if (isFixture() || !frame.requestId) return NOTHING_BILLABLE_WAS_SENT;
  return cancel(madeByEndpoint(job, frame), frame.requestId);
}

export async function cancelShot(
  job: VideoJob,
  shot: JobShot,
  cancel: Canceller = falCancel,
): Promise<CancelOutcome> {
  if (isFixture() || !shot.requestId) return NOTHING_BILLABLE_WAS_SENT;
  return cancel(
    shot.endpoint ?? motionSide(videoModel(shotModelId(job, shot))).endpoint,
    shot.requestId,
  );
}

export async function download(
  url: string,
  out: string,
  fixture?: { framePath?: string; seconds?: number },
): Promise<void> {
  if (url.startsWith("fixture:")) fixtureNetwork();
  if (url === "fixture:cover" && fixture?.framePath) {
    await copyFile(fixture.framePath, out);
    return;
  }
  if (url === "fixture:shot" && fixture?.seconds) {
    await fixtureClip(fixtureMedia("shot.mp4"), fixture.seconds, out, OUTPUT_SIZE);
    return;
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Đường dẫn tải không hợp lệ");
  const res = await fetch(parsed, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) {
    throw Object.assign(new Error(`Không tải được (${res.status})`), { status: res.status });
  }
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
}

export interface LiveFiles {
  place?: Asset;
  cast: Asset[];
  products: Asset[];
  dir: string;
}

function placeholderPath(job: VideoJob, name: string, files: LiveFiles): string {
  const place = /^place-(\d+)$/.exec(name);
  if (place && files.place) {
    const image = files.place.images[Number(place[1]) - 1];
    if (image) return join(assetDir(files.place.id), image.file);
  }
  const cast = /^cast(\d+)-(\d+)$/.exec(name);
  if (cast) {
    const person = files.cast[Number(cast[1]) - 1];
    const image = person?.images[Number(cast[2]) - 1];
    if (person && image) return join(assetDir(person.id), image.file);
  }
  const product = /^product(\d+)-(\d+)$/.exec(name);
  if (product) {
    const shown = files.products[Number(product[1]) - 1];
    const image = shown && productPhotos(shown)[Number(product[2]) - 1];
    if (shown && image) return join(assetDir(shown.id), productPhotoFile(image));
  }
  const keyframe = /^keyframe:(.+)$/.exec(name);
  if (keyframe) {
    const file = job.frames.find((f) => f.id === `kf:${keyframe[1]}`)?.file;
    if (file) return join(files.dir, file);
  }
  throw new Error(`Không tìm thấy tệp cho {{${name}}}`);
}

async function resolveInput(
  client: Fal,
  input: Record<string, unknown>,
  paths: Map<string, { path: string }>,
): Promise<Record<string, unknown>> {
  const urls = new Map<string, string>();
  for (const [name, { path }] of paths) {
    urls.set(name, (await uploadImages(client, [path], 2048))[0] as string);
  }
  const walk = (v: unknown): unknown => {
    const p = placeholderOf(v);
    if (p) {
      const url = urls.get(p);
      if (!url) throw new Error(`Không tìm thấy tệp cho {{${p}}}`);
      return url;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(input) as Record<string, unknown>;
}

function withCorrections(input: Record<string, unknown>, frame: JobFrame): Record<string, unknown> {
  if (typeof input.prompt !== "string") return input;
  const prompt = [input.prompt, rejectedAttemptLine(frame)].filter(Boolean).join(" ");
  return { ...input, prompt: withCorrection(prompt, frame.note) };
}

function stillRequest(
  job: VideoJob,
  frame: JobFrame,
  keyframe: { input: Record<string, unknown> },
) {
  const model = stillModel(job, frame);
  const prompt = typeof keyframe.input.prompt === "string" ? keyframe.input.prompt : "";
  const references = placeholdersIn(keyframe.input).map((name) => `{{${name}}}`);
  return { endpoint: model.endpoint, input: model.input(prompt, references, "9:16") };
}

export async function submitLiveFrame(
  job: VideoJob,
  frame: JobFrame,
  files: LiveFiles,
  stillWanted: () => Promise<boolean>,
): Promise<{ requestId: string; endpoint: string }> {
  const keyframe = job.live?.plan.keyframes.find((k) => k.id === frame.keyframe);
  if (!keyframe) throw new Error("Không tìm thấy khung hình trong kế hoạch");
  const { endpoint, input: body } = stillRequest(job, frame, keyframe);
  const paths = new Map(
    placeholdersIn(body).map((name) => [name, { path: placeholderPath(job, name, files) }]),
  );
  if (isFixture()) {
    fixtureNetwork();
    await stillToBeSent(stillWanted);
    return { requestId: `fixture-${randomUUID()}`, endpoint };
  }
  const client = await fal();
  const input = await resolveInput(client, withCorrections(body, frame), paths);
  await stillToBeSent(stillWanted);
  const requestId = await falSubmit(
    client,
    endpoint,
    input,
    {
      purpose: "video-frame",
      model: stillModelId(job, frame),
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      frame: frame.id,
      attempt: frame.sending,
    },
    "still",
  );
  return { requestId, endpoint };
}

export async function pollLiveFrame(job: VideoJob, frame: JobFrame): Promise<StepPoll> {
  const unit = frameUsd(job, frame);
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = Date.now() - Date.parse(frame.submittedAt ?? new Date().toISOString());
    return elapsed < FIXTURE_FRAME_MS
      ? { state: "pending" }
      : { state: "done", url: "fixture:cover", cost: calculated(unit) };
  }
  const client = await fal();
  const result = await falPoll<unknown>(
    client,
    frame.endpoint as string,
    frame.requestId as string,
    {
      purpose: "video-frame",
      cost: () => unit,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
    },
  );
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = readMediaUrl(result.data, "image");
  if (!url) return { state: "failed", message: "Không nhận được ảnh", cost: result.cost };
  return { state: "done", url, cost: result.cost };
}

export async function submitMotion(
  job: VideoJob,
  shot: JobShot,
  model: VideoModel,
  framePath: string,
): Promise<{ requestId: string; endpoint: string; model: string; seconds: number }> {
  const { endpoint } = motionSide(model);
  const body = motionBody(job, shot, model);
  const seconds = motionSec(model, liveSeconds(job, shot));
  if (isFixture()) {
    fixtureNetwork();
    return { requestId: `fixture-${randomUUID()}`, endpoint, model: model.id, seconds };
  }
  const client = await fal();
  const input = await resolveInput(client, body, new Map([["keyframe", { path: framePath }]]));
  const requestId = await falSubmit(
    client,
    endpoint,
    input,
    {
      purpose: "video-shot",
      model: model.id,
      seconds,
      sessionId: job.sessionId,
      scriptId: job.scriptId,
      shot: shot.index,
      attempt: shot.sending,
    },
    "clip",
  );
  return { requestId, endpoint, model: model.id, seconds };
}

export async function pollMotion(
  job: VideoJob,
  shot: JobShot,
  rates: ClipRates,
): Promise<StepPoll> {
  const usd = shotEstimateUsd(job, shot, rates);
  if (isFixture()) {
    fixtureNetwork();
    const elapsed = Date.now() - Date.parse(shot.submittedAt ?? new Date().toISOString());
    if (shot.failures < fixtureFailures(shot.index + 1) && elapsed > fixtureShotMs(shot) * 0.6) {
      return { state: "failed", message: "Lỗi giả lập" };
    }
    if (elapsed < fixtureShotMs(shot)) return { state: "pending" };
    return {
      state: "done",
      url: "fixture:shot",
      cost: calculated(usd),
      seconds: liveSeconds(job, shot),
    };
  }
  const client = await fal();
  const endpoint = shot.endpoint ?? motionSide(videoModel(shot.model)).endpoint;
  const result = await falPoll<unknown>(client, endpoint, shot.requestId as string, {
    purpose: "video-shot",
    cost: () => usd,
    sessionId: job.sessionId,
    scriptId: job.scriptId,
    shot: shot.index,
  });
  if (result.state === "pending") return { state: "pending" };
  if (result.state === "failed") return result;
  const url = readMediaUrl(result.data, "video");
  if (!url) return { state: "failed", message: "Không nhận được video" };
  return { state: "done", url, cost: result.cost };
}
