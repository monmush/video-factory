import { anchoredDirection, type DirectionEntry } from "./direction";
import type { ScriptLine } from "./ipc";
import type { JobModels, SeriesModels } from "./models";
import type { RestageBasis } from "./restage";
import { wishesChanged } from "./staging-status";
import type { VideoJob } from "./video-job";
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
  if (!direction.length && !own && !restageFrom) return null;
  return {
    direction,
    ...(own ? { ownModels: own } : {}),
    ...(restageFrom ? { restageFrom } : {}),
  };
}

export function anotherTakeModels(used: JobModels, speech: VideoModelId): JobModels {
  const sameForBoth = used.motion === used.speech;
  const motion = sameForBoth && isRoleModelId("motion", speech) ? speech : used.motion;
  return { ...used, speech, motion };
}
