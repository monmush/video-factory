import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type JsonRpcRequest, offlineReply, type SavedToolList } from "./offline";

interface Connection {
  port: number;
  token: string;
}

type Message = Partial<JsonRpcRequest> & { result?: unknown; error?: unknown };

const folder = process.argv[2] ?? "";

let protocolVersion: string | null = null;
let wasOffline = false;

const readJson = <T>(name: string): T | null => {
  try {
    return JSON.parse(readFileSync(join(folder, name), "utf8")) as T;
  } catch {
    return null;
  }
};

const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

class Offline extends Error {}

function post(connection: Connection, message: Message): Promise<string> {
  const body = JSON.stringify(message);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: connection.port,
        path: "/mcp",
        method: "POST",
        headers: {
          authorization: `Bearer ${connection.token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "content-length": Buffer.byteLength(body),
          ...(protocolVersion ? { "mcp-protocol-version": protocolVersion } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode === 401 || res.statusCode === 403) reject(new Offline());
          else resolve(text);
        });
        res.on("error", () => reject(new Offline()));
      },
    );
    req.on("error", () => reject(new Offline()));
    req.end(body);
  });
}

const fromEventStream = (text: string) =>
  text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter(Boolean);

function replies(text: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts =
    trimmed.startsWith("{") || trimmed.startsWith("[") ? [trimmed] : fromEventStream(trimmed);
  return parts.flatMap((part) => {
    const parsed = JSON.parse(part) as unknown;
    return Array.isArray(parsed) ? parsed : [parsed];
  });
}

async function forward(message: Message): Promise<unknown[]> {
  const connection = readJson<Connection>("connection.json");
  if (!connection) throw new Offline();
  return replies(await post(connection, message));
}

function rememberProtocol(answer: unknown) {
  const version = (answer as { result?: { protocolVersion?: unknown } }).result?.protocolVersion;
  if (typeof version === "string") protocolVersion = version;
}

async function handleRequest(message: JsonRpcRequest) {
  try {
    const answers = await forward(message);
    if (message.method === "initialize") answers.forEach(rememberProtocol);
    if (wasOffline) {
      wasOffline = false;
      write({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    }
    for (const answer of answers) write(answer);
  } catch {
    wasOffline = true;
    write(offlineReply(message, readJson<SavedToolList>("tools.json")));
  }
}

function handle(line: string) {
  let message: Message;
  try {
    message = JSON.parse(line) as Message;
  } catch {
    return;
  }
  if (message.id !== undefined && typeof message.method === "string") {
    void handleRequest(message as JsonRpcRequest);
    return;
  }
  if (typeof message.method === "string" && message.method !== "notifications/initialized") {
    void forward(message).catch(() => undefined);
  }
}

createInterface({ input: process.stdin }).on("line", handle);
process.stdin.on("end", () => process.exit(0));
