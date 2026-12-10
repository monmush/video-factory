import { randomUUID } from "node:crypto";
import type { Workspace } from "../../shared/ipc";
import {
  type ClipWanted,
  type MaterialItem,
  madeInPlace,
  reuseOn,
  shortestClipFrom,
  usablePicture,
} from "../../shared/material";
import {
  materialOffer,
  type OfferJob,
  seatingKey,
  withMaterialAvailability,
} from "../../shared/material-offer";
import { OUTPUT_RESOLUTION } from "../../shared/output-size";
import { placeOfVideo } from "../../shared/series-place";
import { onScreenCast, seatsFor } from "../../shared/shot-plan";
import type { VideoJob } from "../../shared/video-job";
import { listMaterial } from "../material";
import { getWorkspace } from "../store";
import type { DirectMaterial } from "./director";
import { StagingStopped } from "./staging";

const reuseInSeries = (ws: Workspace, seriesId: string) =>
  reuseOn(ws.series.find((s) => s.id === seriesId));

export async function reusing(seriesId: string): Promise<boolean> {
  return reuseInSeries(await getWorkspace(), seriesId);
}

const scenesBeingMade = new Map<string, Promise<void>>();

function claimScene(lock: string): () => void {
  let done: () => void = () => undefined;
  const making = new Promise<void>((resolve) => {
    done = resolve;
  });
  scenesBeingMade.set(lock, making);
  return () => {
    if (scenesBeingMade.get(lock) === making) scenesBeingMade.delete(lock);
    done();
  };
}

const settledOrAborted = (making: Promise<void>, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
    void making.then(resolve);
  });

export interface StagingMaterial {
  material?: DirectMaterial;
  release: () => void;
}

const nothingToRelease = () => undefined;

export async function stagingMaterial(
  job: VideoJob,
  others: () => OfferJob[],
  signal: AbortSignal,
): Promise<StagingMaterial> {
  const first = await getWorkspace();
  const place = placeOfVideo(job, first.assets);
  if (!reuseInSeries(first, job.seriesId) || !job.useEnvironment || !place) {
    return { release: nothingToRelease };
  }
  const format = first.series.find((s) => s.id === job.seriesId)?.format;
  const seating = seatsFor(onScreenCast(job.lines, format));
  const lock = `${job.seriesId}#${seatingKey(seating)}`;
  for (;;) {
    if (signal.aborted) throw new StagingStopped();
    const ws = await getWorkspace();
    const offer = materialOffer({
      job,
      seating,
      placeId: place.id,
      items: await listMaterial(job.seriesId),
      assets: ws.assets,
      others: others(),
      clipResolution: OUTPUT_RESOLUTION,
    });
    if (offer) return { material: { offer, newKey: randomUUID }, release: nothingToRelease };
    const making = scenesBeingMade.get(lock);
    if (!making) {
      return { material: { offer: null, newKey: randomUUID }, release: claimScene(lock) };
    }
    await settledOrAborted(making, signal);
  }
}

export async function availabilityIn(seriesId: string): Promise<(job: VideoJob) => VideoJob> {
  const ws = await getWorkspace();
  if (!reuseInSeries(ws, seriesId)) {
    return (job) => withMaterialAvailability(job, { items: [], assets: ws.assets });
  }
  const items = await listMaterial(seriesId);
  return (job) => withMaterialAvailability(job, { items, assets: ws.assets });
}

type MaterialFor = Pick<VideoJob, "seriesId" | "placeId">;

const materialInPlace = async (job: MaterialFor) =>
  (await listMaterial(job.seriesId)).filter((i) => madeInPlace(i, job.placeId));

export async function storedPicture(
  job: MaterialFor,
  key: string,
): Promise<MaterialItem | undefined> {
  const ws = await getWorkspace();
  if (!reuseInSeries(ws, job.seriesId)) return undefined;
  return usablePicture(await materialInPlace(job), ws.assets, key);
}

export async function storedClip(
  job: MaterialFor,
  pictureKey: string,
  want: ClipWanted & { motion: string },
): Promise<MaterialItem | undefined> {
  const ws = await getWorkspace();
  if (!reuseInSeries(ws, job.seriesId)) return undefined;
  const items = await materialInPlace(job);
  const picture = usablePicture(items, ws.assets, pictureKey);
  if (!picture) return undefined;
  return shortestClipFrom(items, ws.assets, {
    ...want,
    pictureId: picture.id,
    resolution: OUTPUT_RESOLUTION,
  });
}
