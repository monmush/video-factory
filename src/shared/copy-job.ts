import {
  anchoredDirection,
  type DirectionEntry,
  productChanged,
  sameSpokenLines,
} from "./direction";
import type { Script, ScriptLine } from "./ipc";
import { type JobModels, type SeriesModels, sameModels } from "./models";
import type { RestageBasis } from "./restage";
import { placeFits, type SeriesPlaces } from "./series-place";
import { wishesChanged } from "./staging-status";
import { modelsOf, type VideoJob } from "./video-job";
import { isRoleModelId, type VideoModelId } from "./video-models";

export interface CopyCarries {
  direction: DirectionEntry[];
  ownModels?: SeriesModels;
  restageFrom?: RestageBasis;
}

type Source = Pick<
  VideoJob,
  "dubbed" | "planning" | "plan" | "direction" | "stagedDirection" | "ownModels"
>;

export function copyCarries(
  source: Source | undefined,
  lines: readonly ScriptLine[],
  basis: RestageBasis | undefined,
  ownModels?: SeriesModels,
): CopyCarries | null {
  if (source?.dubbed) return null;
  const direction = anchoredDirection(source?.direction, lines);
  const staged =
    Boolean(source?.plan) && !source?.planning && !wishesChanged(source ?? {}, direction);
  const own = ownModels ?? source?.ownModels;
  const restageFrom = staged ? basis : undefined;
  if (!direction.length && !own && !restageFrom && !staged) return null;
  return {
    direction,
    ...(own ? { ownModels: own } : {}),
    ...(restageFrom ? { restageFrom } : {}),
  };
}

type StagedSource = Pick<
  VideoJob,
  | "dubbed"
  | "planning"
  | "plan"
  | "lines"
  | "productIds"
  | "direction"
  | "stagedDirection"
  | "useEnvironment"
  | "placeId"
  | "models"
>;

export const stagingCarriesAsIs = (
  source: StagedSource,
  copy: Pick<Script, "lines" | "productIds">,
  places: SeriesPlaces,
  copyModels: JobModels,
): boolean =>
  Boolean(source.plan) &&
  !source.planning &&
  !source.dubbed &&
  source.useEnvironment &&
  placeFits(source.placeId, places) &&
  sameSpokenLines(source.lines, copy.lines) &&
  !productChanged(source, copy) &&
  !wishesChanged(source, anchoredDirection(source.direction, copy.lines)) &&
  sameModels(modelsOf(source), copyModels);

export function anotherTakeModels(used: JobModels, speech: VideoModelId): JobModels {
  const sameForBoth = used.motion === used.speech;
  const motion = sameForBoth && isRoleModelId("motion", speech) ? speech : used.motion;
  return { ...used, speech, motion };
}
