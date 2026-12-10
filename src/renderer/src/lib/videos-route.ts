export interface VideosSearch {
  video?: string;
}

export function videosSearch(search: Record<string, unknown>): VideosSearch {
  return typeof search.video === "string" && search.video ? { video: search.video } : {};
}
