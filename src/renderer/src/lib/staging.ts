import type { Script } from "@shared/ipc";
import { type SeriesPlaces, seriesPlaces } from "@shared/series-place";
import {
  needsStaging,
  type OutdatedReason,
  outdatedReasons,
  type StagingStatus,
  stageable,
  stagingStatus,
} from "@shared/staging-status";
import { useMemo } from "react";
import { useVideoJobs } from "./video-jobs";
import { useWorkspace } from "./workspace";

export function useSeriesPlaces(sessionId: string): SeriesPlaces {
  const { sessions, series, assets } = useWorkspace();
  const session = sessions.find((s) => s.id === sessionId);
  const ofSession = series.find((s) => s.id === session?.seriesId);
  return useMemo(() => seriesPlaces(ofSession, assets), [ofSession, assets]);
}

export const useHasPlace = (sessionId: string): boolean =>
  useSeriesPlaces(sessionId).reference !== null;

export interface ScriptStaging {
  status: StagingStatus;
  reasons: OutdatedReason[];
  canStage: boolean;
}

export function stagingOf(
  job: Parameters<typeof stagingStatus>[0],
  script: Script,
  places: SeriesPlaces,
): ScriptStaging {
  const status = stagingStatus(job, script, places);
  return {
    status,
    reasons: outdatedReasons(job, script, places),
    canStage: stageable(script) && needsStaging(status),
  };
}

export function useStaging(sessionId: string, script: Script): ScriptStaging {
  const jobs = useVideoJobs(sessionId);
  const places = useSeriesPlaces(sessionId);
  if (!jobs) return { status: "none", reasons: [], canStage: false };
  return stagingOf(jobs.jobs.get(script.id), script, places);
}

export const STAGE_LABEL: Partial<Record<StagingStatus, string>> = {
  none: "Dàn dựng",
  outdated: "Cập nhật dàn dựng",
  failed: "Thử lại dàn dựng",
};
