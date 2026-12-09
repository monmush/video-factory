export interface StagingSearch {
  video?: string;
  scene?: number;
}

export function stagingSearch(search: Record<string, unknown>): StagingSearch {
  const video = typeof search.video === "string" && search.video ? search.video : null;
  const scene = Number(search.scene);
  return {
    ...(video ? { video } : {}),
    ...(video && Number.isInteger(scene) && scene > 0 ? { scene } : {}),
  };
}
