export const OPEN_THE_APP = "Hãy mở M5 Studio rồi thử lại.";

export const OUTCOME_UNKNOWN =
  "Chưa rõ việc này đã xong chưa vì M5 Studio không trả lời. Hãy xem lại trong M5 Studio rồi mới thử lại.";

export const NO_ANSWER = "M5 Studio chưa trả lời được. Thử lại sau.";

const FALLBACK_PROTOCOL = "2025-06-18";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface SavedToolList {
  instructions?: string;
  tools?: unknown[];
}

export type Message = {
  jsonrpc?: unknown;
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function asMessage(value: unknown): Message | null {
  if (!isRecord(value)) return null;
  const { id, method, params } = value;
  if (id !== undefined && typeof id !== "string" && typeof id !== "number") return null;
  if (method !== undefined && typeof method !== "string") return null;
  if (params !== undefined && !isRecord(params)) return null;
  return value as Message;
}

export const isRequest = (message: Message): message is JsonRpcRequest =>
  message.id !== undefined && typeof message.method === "string";

export const answers = (request: JsonRpcRequest, replies: unknown[]) =>
  replies.some((reply) => isRecord(reply) && reply.id === request.id);

export type JsonRpcReply =
  | { jsonrpc: "2.0"; id: string | number; result: unknown }
  | { jsonrpc: "2.0"; id: string | number; error: { code: number; message: string } };

const toolResult = (request: JsonRpcRequest, text: string): JsonRpcReply => ({
  jsonrpc: "2.0",
  id: request.id,
  result: { content: [{ type: "text", text }], isError: true },
});

function onlyReads(request: JsonRpcRequest, saved: SavedToolList | null) {
  const name = request.params?.name;
  const tool = saved?.tools?.find((t) => isRecord(t) && t.name === name);
  return isRecord(tool) && isRecord(tool.annotations) && tool.annotations.readOnlyHint === true;
}

export function lostReply(request: JsonRpcRequest, saved: SavedToolList | null): JsonRpcReply {
  if (request.method === "tools/call" && !onlyReads(request, saved)) {
    return toolResult(request, OUTCOME_UNKNOWN);
  }
  return offlineReply(request, saved);
}

export function unansweredReply(
  request: JsonRpcRequest,
  saved: SavedToolList | null,
): JsonRpcReply {
  if (request.method !== "tools/call") {
    return { jsonrpc: "2.0", id: request.id, error: { code: -32603, message: NO_ANSWER } };
  }
  return toolResult(request, onlyReads(request, saved) ? NO_ANSWER : OUTCOME_UNKNOWN);
}

export function offlineReply(request: JsonRpcRequest, saved: SavedToolList | null): JsonRpcReply {
  const reply = (result: unknown): JsonRpcReply => ({ jsonrpc: "2.0", id: request.id, result });
  switch (request.method) {
    case "initialize":
      return reply({
        protocolVersion:
          typeof request.params?.protocolVersion === "string"
            ? request.params.protocolVersion
            : FALLBACK_PROTOCOL,
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "m5-studio", version: "offline" },
        instructions: saved?.instructions ?? OPEN_THE_APP,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: saved?.tools ?? [] });
    case "tools/call":
      return toolResult(request, OPEN_THE_APP);
    default:
      return {
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: OPEN_THE_APP },
      };
  }
}
