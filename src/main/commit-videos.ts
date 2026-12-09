import type { Session } from "../shared/ipc";
import * as board from "./board";
import { approveSession } from "./store";
import * as video from "./video/runner";

export async function commitToVideos(
  sessionId: string,
  scriptIds?: string[],
  askingTurn?: string,
): Promise<Session> {
  const ids = await board.scriptsToCommit(sessionId, scriptIds, askingTurn);
  await video.assertStaged(sessionId, ids);
  return approveSession(sessionId, ids);
}

export async function commitBeforeStaging(
  sessionId: string,
  scriptIds: string[],
  askingTurn?: string,
): Promise<Session> {
  return approveSession(sessionId, await board.scriptsToCommit(sessionId, scriptIds, askingTurn));
}
