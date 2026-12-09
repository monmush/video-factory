import { videoUntouched } from "./edit-in-place";
import type { Asset, Series } from "./ipc";
import { framesToMake, type VideoJob } from "./video-job";

export const NO_PLACE = "Series chưa có bối cảnh";
export const PLACE_GONE = "Bối cảnh của video không còn trong Thư viện";

type PlaceAsset = Pick<Asset, "id" | "images">;

const withPhotos = <A extends PlaceAsset>(assets: readonly A[], id: string | undefined) => {
  const asset = id ? assets.find((a) => a.id === id) : undefined;
  return asset?.images.length ? asset : undefined;
};

export const seriesPlaceId = (
  series: Pick<Series, "environmentIds"> | undefined,
  assets: readonly PlaceAsset[],
): string | null => series?.environmentIds?.find((id) => withPhotos(assets, id)) ?? null;

export const hasPlace = (
  series: Pick<Series, "environmentIds"> | undefined,
  assets: readonly PlaceAsset[],
): boolean => seriesPlaceId(series, assets) !== null;

export const placeOfVideo = <A extends PlaceAsset>(
  job: Pick<VideoJob, "placeId">,
  assets: readonly A[],
): A | undefined => withPhotos(assets, job.placeId);

export const placeGone = (
  job: Pick<VideoJob, "useEnvironment" | "placeId">,
  assets: readonly PlaceAsset[],
): boolean => job.useEnvironment && !placeOfVideo(job, assets);

export const placeNeededButGone = (job: VideoJob, assets: readonly PlaceAsset[]): boolean =>
  placeGone(job, assets) && framesToMake(job).length > 0;

export function withPlaceOfOldVideo(job: VideoJob, placeId: string | null): VideoJob {
  if (!job.useEnvironment || job.placeId || job.placeUnknown) return job;
  return placeId ? { ...job, placeId } : { ...job, placeUnknown: true };
}

export const stagedInAnotherPlace = (
  job: Pick<VideoJob, "useEnvironment" | "placeId">,
  placeId: string | null,
): boolean => job.useEnvironment && job.placeId !== placeId;

export const stagedWithoutPlace = (job: VideoJob): boolean =>
  Boolean(job.plan) && !job.useEnvironment && videoUntouched(job);
