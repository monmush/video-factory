import { anchoredDirection, type DirectionEntry } from "./direction";
import type { ScriptLine } from "./ipc";
import type { SeriesModels } from "./models";
import type { RestageBasis } from "./restage";
import { wishesChanged } from "./staging-status";
import type { VideoJob } from "./video-job";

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
