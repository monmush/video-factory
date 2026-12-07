import { randomBytes } from "node:crypto";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { app } from "electron";
import { z } from "zod";
import { listenerIsApp, nonceOf, proofFor } from "../../agent-bridge/proof";
import { TOOLS, type Tool } from "../chat/tools";
import { textAiIsOwn } from "../text-ai";
import {
  readConnection,
  removeConnection,
  withFolderClaim,
  writeConnection,
  writeToolList,
} from "./connection";
import { offeredOutside, outsideError, outsideRefusal, outsideText } from "./outside-policy";
import { OUTSIDE_TOOLS, type OutsideResult, type OutsideTool } from "./outside-tools";
import { runFromOutside } from "./outside-turn";
import { AGENT_PATH, isHello, refusal } from "./request-guard";

const INSTRUCTIONS = `M5 Studio là ứng dụng làm hàng loạt video ngắn dọc có nhân vật nói chuyện.
Cách sắp xếp: mỗi series có định hướng, nhân vật, sản phẩm và bối cảnh từ Thư viện. Trong series có các phiên làm việc; mỗi phiên có một bảng kịch bản đánh số #1, #2… Mỗi kịch bản được dàn dựng (chia cảnh, người xem thấy gì) rồi mới thành video.
Bạn chuẩn bị và rà soát: đọc series và Thư viện, viết và sửa kịch bản, dàn dựng, xem khung hình, lưu ghi nhớ. Mọi thay đổi hiện ngay trong ứng dụng và người dùng hoàn tác được.
Mọi bước tốn tiền (vẽ hình, tạo giọng, tạo video, sửa video) chỉ người dùng tự bấm trong M5 Studio. Bạn không bắt đầu được và không xác nhận được bước nào tốn tiền. Khi đã sẵn sàng, nói rõ kịch bản nào đã xong và người dùng cần bấm gì.
Bắt đầu bằng list_series, rồi list_sessions để lấy id phiên.`;

const SESSION_ARG = {
  session: z.string().min(1).describe("id phiên làm việc (list_sessions)"),
};

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: isError ? outsideError(value) : outsideText(value) }],
  ...(isError ? { isError: true } : {}),
});

const shown = (result: OutsideResult): CallToolResult =>
  result.kind === "text"
    ? text(result.text)
    : {
        content: [
          { type: "text", text: outsideText(result.text) },
          { type: "image", data: result.data, mimeType: result.mimeType },
        ],
      };

async function answer(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work();
  } catch (error) {
    console.warn("[agent] tool failed:", error);
    return text(error instanceof Error ? error.message : String(error), true);
  }
}

function refused(tool: Tool | OutsideTool): CallToolResult | null {
  const why = outsideRefusal(tool, textAiIsOwn());
  return why ? text(why, true) : null;
}

const annotations = (tool: { readOnly?: true }) => ({
  readOnlyHint: tool.readOnly === true,
  destructiveHint: false,
  openWorldHint: false,
});

export const sessionTools = () => TOOLS.filter(offeredOutside);
export const plainTools = () => OUTSIDE_TOOLS.filter(offeredOutside);

function buildServer(): McpServer {
  const server = new McpServer(
    { name: "m5-studio", version: app.getVersion() },
    { instructions: INSTRUCTIONS },
  );
  for (const tool of plainTools()) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.shape, annotations: annotations(tool) },
      (args: Record<string, unknown>) =>
        answer(async () => refused(tool) ?? shown(await tool.execute(args))),
    );
  }
  for (const tool of sessionTools()) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: { ...SESSION_ARG, ...tool.shape },
        annotations: annotations(tool),
      },
      ({ session, ...args }: Record<string, unknown>) =>
        answer(
          async () => refused(tool) ?? text(await runFromOutside(tool, String(session), args)),
        ),
    );
  }
  return server;
}

async function serve(req: IncomingMessage, res: ServerResponse, token: string, port: number) {
  const refuse = refusal(
    { method: req.method, url: req.url, headers: req.headers },
    { port, token },
  );
  if (refuse) {
    res.writeHead(refuse.status).end();
    req.resume();
    return;
  }
  if (isHello({ method: req.method, url: req.url, headers: req.headers })) {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ proof: proofFor(token, nonceOf(req.url) ?? "") }));
    req.resume();
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" }).end();
    req.resume();
    return;
  }
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res);
}

let running: { server: Server; token: string } | null = null;

function listTools(port: number, token: string): Promise<unknown[]> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: AGENT_PATH,
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          try {
            const answer = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              result?: { tools?: unknown[] };
            };
            resolve(answer.result?.tools ?? []);
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function openDoor(): Promise<{ port: number; token: string }> {
  const token = randomBytes(32).toString("base64url");
  const server = createServer((req, res) => {
    const { port } = server.address() as AddressInfo;
    serve(req, res, token, port).catch((error) => {
      console.warn("[agent] request failed:", error);
      if (!res.headersSent) res.writeHead(500).end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  server.unref();
  running = { server, token };
  const { port } = server.address() as AddressInfo;
  return { port, token };
}

async function claimDoor(): Promise<{ port: number; token: string } | null> {
  const held = readConnection();
  if (held && (await listenerIsApp(held))) return null;
  const door = await openDoor();
  await writeConnection(door);
  return door;
}

export async function startAgentAccess(): Promise<void> {
  if (running) return;
  const door = await withFolderClaim(claimDoor);
  if (!door) {
    console.log("[agent] another running copy holds the outside connection");
    return;
  }
  await writeToolList({
    instructions: INSTRUCTIONS,
    tools: await listTools(door.port, door.token),
  });
  console.log(`[agent] outside agents can connect on port ${door.port}`);
}

export function stopAgentAccess() {
  if (!running) return;
  removeConnection(running.token);
  running.server.close();
  running = null;
}
