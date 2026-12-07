export const OPEN_THE_APP = "Hãy mở M5 Studio rồi thử lại.";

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

export type JsonRpcReply =
  | { jsonrpc: "2.0"; id: string | number; result: unknown }
  | { jsonrpc: "2.0"; id: string | number; error: { code: number; message: string } };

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
      return reply({ content: [{ type: "text", text: OPEN_THE_APP }], isError: true });
    default:
      return {
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: OPEN_THE_APP },
      };
  }
}
