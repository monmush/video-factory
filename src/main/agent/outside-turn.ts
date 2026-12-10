import { randomUUID } from "node:crypto";
import type { ChatMessage } from "../../shared/ipc";
import { undoCount } from "../../shared/turn-changes";
import * as board from "../board";
import type { Tool, ToolHost } from "../chat/tools";
import { toolIsWork } from "../ipc-activity";
import { recordSessionWork } from "../store";
import * as video from "../video/runner";
import type { Priced } from "./quotes";

const FROM_OUTSIDE = " (ngoài ứng dụng)";

const neverStopped = new Promise<void>(() => {});

const refuseButtons = () => {
  throw new Error("Việc này chỉ làm được trong M5 Studio.");
};

function readingHost(sessionId: string): ToolHost {
  return {
    sessionId,
    log: { messageId: "", touched: new Set() },
    label() {},
    offerChoices: refuseButtons,
    proposeFix: refuseButtons,
    request: "",
    stopped: neverStopped,
    outside: true,
  };
}

function changeOutsideMessage(
  sessionId: string,
  messageId: string,
  change: (m: ChatMessage) => void,
) {
  return board
    .mutateBoard(sessionId, (b) => {
      const m = b.messages.find((x) => x.id === messageId);
      if (m) change(m);
    })
    .catch((error) => console.error("[agent] could not update the chat", error));
}

async function changingHost(sessionId: string, tool: Tool, quoted: Priced | undefined) {
  const messageId = randomUUID();
  const partId = randomUUID();
  const message: ChatMessage = {
    id: messageId,
    role: "assistant",
    text: "",
    parts: [
      {
        type: "tool",
        id: partId,
        name: tool.name,
        label: `${tool.pending}${FROM_OUTSIDE}`,
        status: "running",
      },
    ],
    pending: true,
    at: board.now(),
  };
  board.runningRequests.add(messageId);
  await board.mutateBoard(sessionId, (b) => {
    board.clearMarks(b);
    b.messages.push(message);
  });
  const touched = new Set<string>();
  const unspent = { usd: 0 };
  const host: ToolHost = {
    ...readingHost(sessionId),
    log: { messageId, touched },
    ...(quoted ? { quoted } : {}),
    notSpent(usd) {
      unspent.usd += usd;
    },
    label(text) {
      void changeOutsideMessage(sessionId, messageId, (m) => {
        const part = m.parts?.find((p) => p.type === "tool" && p.id === partId);
        if (part?.type === "tool") part.label = `${text}${FROM_OUTSIDE}`;
      });
    },
  };
  const finish = async (failed: boolean) => {
    await changeOutsideMessage(sessionId, messageId, (m) => {
      m.pending = false;
      m.outcome = failed ? "failed" : "done";
      for (const part of m.parts ?? []) {
        if (part.type === "tool") part.status = failed ? "error" : "done";
      }
      if (m.undo && !undoCount(m)) delete m.undo;
    });
    board.runningRequests.delete(messageId);
    if (touched.size) await rememberOutsideEdits(sessionId, touched);
  };
  return { host, finish, unspent };
}

const rememberOutsideEdits = (sessionId: string, ids: Set<string>) =>
  board
    .mutateBoard(sessionId, (b) => {
      const present = [...ids].filter((id) => b.scripts.some((s) => s.id === id && !s.deletedAt));
      if (present.length) b.handEdited = [...new Set([...(b.handEdited ?? []), ...present])];
    })
    .catch(() => undefined);

export interface OutsideTurn {
  text: string;
  unspentUsd: number;
}

export async function priceFromOutside(tool: Tool, sessionId: string, args: unknown) {
  await board.findSession(sessionId);
  if (!tool.price) throw new Error("Việc này chỉ làm được trong M5 Studio.");
  return tool.price(args, readingHost(sessionId));
}

export async function runFromOutside(
  tool: Tool,
  sessionId: string,
  args: unknown,
  quoted?: Priced,
): Promise<OutsideTurn> {
  await board.findSession(sessionId);
  if (tool.readOnly)
    return { text: await tool.execute(args, readingHost(sessionId)), unspentUsd: 0 };
  if (toolIsWork(tool)) await recordSessionWork(sessionId);
  const { host, finish, unspent } = await changingHost(sessionId, tool, quoted);
  const releaseStaging = video.holdStaging(sessionId);
  try {
    const text = await tool.execute(args, host);
    await finish(false);
    return { text, unspentUsd: unspent.usd };
  } catch (error) {
    await finish(true);
    throw error;
  } finally {
    releaseStaging();
  }
}
