import { videoUntouched } from "./edit-in-place";
import type { Asset, Series } from "./ipc";
import { framesToMake, type VideoJob } from "./video-job";

export const NO_PLACE = "Series chưa có bối cảnh";
export const PLACE_GONE = "Bối cảnh của video không còn trong Thư viện";

type PlaceAsset = Pick<Asset, "id" | "images">;

export interface SeriesPlaces {
  reference: string | null;
  pool: readonly string[] | null;
}

const withPhotos = <A extends PlaceAsset>(assets: readonly A[], id: string | undefined) => {
  const asset = id ? assets.find((a) => a.id === id) : undefined;
  return asset?.images.length ? asset : undefined;
};

export const seriesPlaceId = (
  series: Pick<Series, "environmentIds"> | undefined,
  assets: readonly PlaceAsset[],
): string | null => series?.environmentIds?.find((id) => withPhotos(assets, id)) ?? null;

export const seriesPlaces = (
  series: Pick<Series, "environmentIds" | "inventPlaces"> | undefined,
  assets: readonly PlaceAsset[],
): SeriesPlaces => ({
  reference: seriesPlaceId(series, assets),
  pool: series?.inventPlaces
    ? series.environmentIds.filter((id) => assets.some((a) => a.id === id))
    : null,
});

export const onlyPlace = (reference: string | null): SeriesPlaces => ({ reference, pool: null });

export const placeFits = (placeId: string | null | undefined, places: SeriesPlaces): boolean => {
  if (places.reference === null || !placeId) return false;
  return places.pool ? places.pool.includes(placeId) : placeId === places.reference;
};

export const hasPlace = (
  series: Pick<Series, "environmentIds"> | undefined,
  assets: readonly PlaceAsset[],
): boolean => seriesPlaceId(series, assets) !== null;

export const placePictureAwaited = (job: Pick<VideoJob, "placePicture">): boolean =>
  Boolean(job.placePicture && !job.placePicture.made);

export const placeOfVideo = <A extends PlaceAsset>(
  job: Pick<VideoJob, "placeId" | "placePicture">,
  assets: readonly A[],
): A | undefined => {
  const asset = job.placeId ? assets.find((a) => a.id === job.placeId) : undefined;
  return asset && (asset.images.length || placePictureAwaited(job)) ? asset : undefined;
};

export const PLACE_PICTURES_MADE = 1;

export const placePhotosOnceMade = (place: PlaceAsset): number =>
  place.images.length || PLACE_PICTURES_MADE;

export const placeGone = (
  job: Pick<VideoJob, "useEnvironment" | "placeId" | "placePicture">,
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
  places: SeriesPlaces,
): boolean => job.useEnvironment && !placeFits(job.placeId, places);

export const stagedWithoutPlace = (job: VideoJob): boolean =>
  Boolean(job.plan) && !job.useEnvironment && videoUntouched(job);
