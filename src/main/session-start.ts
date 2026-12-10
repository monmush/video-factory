import type { Session } from "../shared/ipc";
import { record } from "./activity";
import * as chat from "./chat/runtime";
import { createSession } from "./store";

export async function startSession(input: {
  seriesId: string;
  request?: string;
  name?: string;
}): Promise<Session> {
  const session = await createSession(input);
  record({
    name: "session-created",
    sessionId: session.id,
    seriesId: session.seriesId,
    sessionName: session.name,
    request: session.request ?? "",
  });
  if (session.request) await chat.startFromRequest(session.id);
  return session;
}
