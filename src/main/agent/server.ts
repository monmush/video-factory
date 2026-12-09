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
import { record } from "../activity";
import { TOOLS, type Tool } from "../chat/tools";
import { dataDir } from "../paths";
import { textAiIsOwn } from "../text-ai";
import { spendGuard } from "./agent-spending";
import {
  readConnection,
  removeConnection,
  withFolderClaim,
  writeConnection,
  writeToolList,
} from "./connection";
import { LIBRARY_TOOLS } from "./library-tools";
import { callOutside, listed, type OutsideEntry, offered } from "./outside-dispatch";
import { OUTSIDE_TOOLS, type OutsideTool } from "./outside-tools";
import { priceFromOutside, runFromOutside } from "./outside-turn";
import { AGENT_PATH, isHello, refusal } from "./request-guard";

const INSTRUCTIONS = `M5 Studio là ứng dụng làm hàng loạt video ngắn dọc có nhân vật nói chuyện.
Cách sắp xếp: mỗi series có định hướng, nhân vật, sản phẩm và bối cảnh từ Thư viện. Trong series có các phiên làm việc; mỗi phiên có một bảng kịch bản đánh số #1, #2…; số của một kịch bản không bao giờ đổi Mỗi kịch bản được dàn dựng (chia cảnh, người xem thấy gì) rồi mới thành video.
Thứ tự: Thư viện (create_library_item, make_library_picture, make_voice; Thư viện chưa có nhân vật hay bối cảnh thì add_starter_characters, add_starter_places thêm mục mẫu miễn phí), series (create_series, update_series), phiên làm việc (create_session, update_session), kịch bản (add_script, add_scripts), dàn dựng (stage_scripts), video (make_videos, list_videos, fix_video). Sản phẩm cần ảnh gốc nên người dùng thêm trong M5 Studio.
Ứng dụng tự gán sản phẩm cho kịch bản mới theo cài đặt của series (read_series cho biết); chỉ nêu sản phẩm khi người dùng nêu. Với add_script, viết kịch bản quanh sản phẩm đó và gửi product.
Bạn làm được ảnh, giọng và video, nhưng đó là việc tốn tiền: lần gọi đầu chỉ báo giá. Luôn báo người dùng việc sẽ làm và giá, chỉ khi họ đồng ý mới gọi lại với quote. Không tự đồng ý thay người dùng. Người dùng đặt giới hạn chi mỗi ngày cho bạn trong M5 Studio.
Muốn tạo nhiều video một lần từ kịch bản: make_videos_from_scripts (tự dàn dựng rồi tạo video); giá của nó là mức tối đa.
Ngân sách: tính cho mỗi video, không cho cả lô. Hỏi về giá, tiền hay ngân sách: read_prices trước, rồi đưa người dùng 2–3 lựa chọn có giá (độ dài hay mức ngân sách). Người dùng chọn: set_budget (miễn phí, chỉ số tiền), hoặc budget_usd khi create_series. Độ dài là target_seconds của series (update_series), không thuộc ngân sách; series có ngân sách thì độ dài không vừa bị từ chối kèm giá. Mô hình chọn bằng set_models (mỗi loại auto hoặc một mô hình), có hay không có ngân sách. Có ngân sách thì loại để Tự động lấy mô hình tốt nhất vừa ngân sách, và mô hình làm video vượt ngân sách bị từ chối. Series có ngân sách thì mỗi video không tự chi quá trần (ngân sách cộng phần dự phòng); video hết trần chờ ở đó, continue_video cho nó chi thêm đúng phần còn thiếu, stop_video để thôi. Kịch bản chưa dàn dựng mà vượt: shorten_scripts. Video vượt ngân sách không tạo được cho tới khi người dùng chọn: fit_to_budget (đưa về ngân sách) hoặc keep_over_budget (giữ nguyên). Trước mọi bước tốn tiền, báo giá và hỏi người dùng. Bị từ chối vì ngân sách hay trần thì báo người dùng con số trong lời từ chối và các cách đi tiếp; không tìm cách khác để vượt.
Đổi chữ vài câu của một video đã xong (cùng người nói, cùng vị trí): fix_video với change_words; chỉ đoạn lời có chữ đổi được làm lại, kịch bản theo lời mới, không có bản mới. Câu bị từ chối vì nội dung (read_video ghi "bị từ chối"): ứng dụng không gửi lại đúng lời đó; viết lời mới giữ ý và giọng điệu rồi fix_video với change_words, video tạo tiếp phần còn lại. Thêm, bớt, đổi chỗ câu hay muốn một bản khác: edit_lines (bản mới, cần video mới).
Mọi thay đổi hiện ngay trong ứng dụng; thay đổi trong phiên làm việc người dùng hoàn tác được, và dừng được video ở đó.
Bắt đầu bằng list_series; list_sessions cho id phiên. read_prices, set_budget và set_models chỉ cần series.`;

const SESSION_ARG = {
  session: z.string().min(1).describe("id phiên làm việc (list_sessions)"),
};

const termsOf = (tool: Tool | OutsideTool) => ({
  name: tool.name,
  description: tool.description,
  cost: tool.cost,
  ...(tool.needsOwnAi ? { needsOwnAi: tool.needsOwnAi } : {}),
  ...(tool.reach ? { reach: tool.reach } : {}),
  ...(tool.readOnly ? { readOnly: tool.readOnly } : {}),
  ...(tool.destructive ? { destructive: tool.destructive } : {}),
});

const SESSION_OR_SERIES_ARG = {
  session: SESSION_ARG.session
    .optional()
    .describe("id phiên làm việc (list_sessions); bỏ trống khi đã có series"),
};

const sessionEntry = (tool: Tool): OutsideEntry => ({
  ...termsOf(tool),
  shape: { ...(tool.withoutSession ? SESSION_OR_SERIES_ARG : SESSION_ARG), ...tool.shape },
  ...(tool.price
    ? { price: ({ session, ...args }) => priceFromOutside(tool, String(session), args) }
    : {}),
  async call({ session, ...args }, quoted) {
    if (session === undefined && tool.withoutSession) {
      return { kind: "text", text: await tool.withoutSession(args) };
    }
    const turn = await runFromOutside(tool, String(session), args, quoted);
    return { kind: "text", text: turn.text, unspentUsd: turn.unspentUsd };
  },
});

const plainEntry = (tool: OutsideTool): OutsideEntry => ({
  ...termsOf(tool),
  shape: tool.shape,
  ...(tool.price ? { price: tool.price } : {}),
  call: (args, quoted) => tool.execute(args, quoted),
});

export const outsideEntries = (): OutsideEntry[] =>
  offered([
    ...OUTSIDE_TOOLS.map(plainEntry),
    ...LIBRARY_TOOLS.map(plainEntry),
    ...TOOLS.map(sessionEntry),
  ]);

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
  server.oninitialized = () => {
    const client = server.getClientVersion();
    record({
      name: "agent-connected",
      client: client?.name ?? "",
      clientVersion: client?.version ?? "",
    });
  };
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed(entries) }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const roots = privateRoots();
    const result: CallToolResult = await callOutside(
      entries,
      {
        name: request.params.name,
        args: request.params.arguments,
        ownTextAi: textAiIsOwn(),
        roots: [...new Set([...roots, ...roots.map((r) => r.replace(/^\/private/, ""))])],
      },
      spendGuard(),
      record,
    );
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
