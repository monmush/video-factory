import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import {
  createServer,
  type Server as HttpServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { app } from "electron";
import { z } from "zod";
import { listenerIsApp, nonceOf, proofFor } from "../../agent-bridge/proof";
import { TOOLS, type Tool } from "../chat/tools";
import { dataDir } from "../paths";
import { textAiIsOwn } from "../text-ai";
import {
  readConnection,
  removeConnection,
  withFolderClaim,
  writeConnection,
  writeToolList,
} from "./connection";
import { callOutside, listed, type OutsideEntry, offered } from "./outside-dispatch";
import { OUTSIDE_TOOLS, type OutsideTool } from "./outside-tools";
import { runFromOutside } from "./outside-turn";
import { AGENT_PATH, isHello, refusal } from "./request-guard";

const INSTRUCTIONS = `M5 Studio là ứng dụng làm hàng loạt video ngắn dọc có nhân vật nói chuyện.
Cách sắp xếp: mỗi series có định hướng, nhân vật, sản phẩm và bối cảnh từ Thư viện. Trong series có các phiên làm việc; mỗi phiên có một bảng kịch bản đánh số #1, #2… Mỗi kịch bản được dàn dựng (chia cảnh, người xem thấy gì) rồi mới thành video.
Thứ tự: series (create_series, update_series), rồi phiên làm việc (create_session), rồi kịch bản (add_script, add_scripts), rồi dàn dựng. Nhân vật, sản phẩm, bối cảnh chỉ chọn từ Thư viện đã có.
Bạn chuẩn bị và rà soát: đọc và tạo series, viết và sửa kịch bản, dàn dựng, xem khung hình, lưu ghi nhớ. Mọi thay đổi hiện ngay trong ứng dụng; thay đổi trong phiên làm việc người dùng hoàn tác được.
Ảnh, giọng và video chỉ người dùng tự làm trong M5 Studio, cũng như mọi bước tốn tiền. Bạn không bắt đầu được và không xác nhận được bước nào tốn tiền. Khi đã sẵn sàng, nói rõ việc gì đã xong và người dùng cần làm gì.
Bắt đầu bằng list_series; list_sessions cho id phiên.`;

const SESSION_ARG = {
  session: z.string().min(1).describe("id phiên làm việc (list_sessions)"),
};

const sessionEntry = (tool: Tool): OutsideEntry => ({
  ...tool,
  shape: { ...SESSION_ARG, ...tool.shape },
  async call({ session, ...args }) {
    return { kind: "text", text: await runFromOutside(tool, String(session), args) };
  },
});

const plainEntry = (tool: OutsideTool): OutsideEntry => ({
  ...tool,
  call: (args) => tool.execute(args),
});

export const outsideEntries = (): OutsideEntry[] =>
  offered([...OUTSIDE_TOOLS.map(plainEntry), ...TOOLS.map(sessionEntry)]);

const privateRoots = () =>
  [homedir(), tmpdir(), app.getPath("userData"), app.getPath("appData"), dataDir()].map((path) =>
    realpathOr(path),
  );

function realpathOr(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function buildServer(): Server {
  const entries = outsideEntries();
  const server = new Server(
    { name: "m5-studio", version: app.getVersion() },
    { capabilities: { tools: { listChanged: true } }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed(entries) }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const roots = privateRoots();
    const result: CallToolResult = await callOutside(entries, {
      name: request.params.name,
      args: request.params.arguments,
      ownTextAi: textAiIsOwn(),
      roots: [...new Set([...roots, ...roots.map((r) => r.replace(/^\/private/, ""))])],
    });
    return result;
  });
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

let running: { server: HttpServer; token: string } | null = null;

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

let stopping = false;

async function heldByLiveCopy() {
  const held = readConnection();
  return Boolean(held && (await listenerIsApp(held)));
}

async function claimDoor(): Promise<{ port: number; token: string } | null> {
  if (stopping || (await heldByLiveCopy())) return null;
  const door = await openDoor();
  await writeConnection(door);
  return door;
}

export async function startAgentAccess(): Promise<void> {
  if (running) return;
  const door = await withFolderClaim(claimDoor, async () => !stopping && !(await heldByLiveCopy()));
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
  stopping = true;
  if (!running) return;
  removeConnection(running.token);
  running.server.close();
  running = null;
}
