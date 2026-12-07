import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
  answers,
  asMessage,
  isRequest,
  type JsonRpcRequest,
  lostReply,
  type Message,
  offlineReply,
  type SavedToolList,
  unansweredReply,
} from "./offline";
import { type Door, isDoor, listenerIsApp } from "./proof";

const folder = process.argv[2] ?? "";

let protocolVersion: string | null = null;
let wasOffline = false;

const readJson = (name: string): unknown => {
  try {
    return JSON.parse(readFileSync(join(folder, name), "utf8"));
  } catch {
    return null;
  }
};

const savedTools = () => (readJson("tools.json") as SavedToolList | null) ?? null;

const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

class Offline extends Error {}

class Lost extends Error {}

async function provenDoor(): Promise<Door> {
  const door = readJson("connection.json");
  if (!isDoor(door) || !(await listenerIsApp(door))) throw new Offline();
  return door;
}

function post(door: Door, message: Message): Promise<{ status: number; text: string }> {
  const body = JSON.stringify(message);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: door.port,
        path: "/mcp",
        method: "POST",
        headers: {
          authorization: `Bearer ${door.token}`,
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
          if (res.statusCode === 401 || res.statusCode === 403) reject(new Offline());
          else
            resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") });
        });
        res.on("error", () => reject(new Lost()));
      },
    );
    req.on("error", (error: NodeJS.ErrnoException) =>
      reject(error.code === "ECONNREFUSED" ? new Offline() : new Lost()),
    );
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
    try {
      const parsed = JSON.parse(part) as unknown;
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [];
    }
  });
}

async function forward(message: Message): Promise<unknown[]> {
  const door = await provenDoor();
  return replies((await post(door, message)).text);
}

function rememberProtocol(answer: unknown) {
  const version = (answer as { result?: { protocolVersion?: unknown } } | null)?.result
    ?.protocolVersion;
  if (typeof version === "string") protocolVersion = version;
}

async function handleRequest(message: JsonRpcRequest) {
  let got: unknown[];
  try {
    got = await forward(message);
  } catch (error) {
    if (error instanceof Lost) write(lostReply(message, savedTools()));
    else {
      wasOffline = true;
      write(offlineReply(message, savedTools()));
    }
    return;
  }
  if (message.method === "initialize") got.forEach(rememberProtocol);
  if (wasOffline) {
    wasOffline = false;
    write({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
  }
  for (const answer of got) write(answer);
  if (!answers(message, got)) write(unansweredReply(message, savedTools()));
}

function handle(line: string) {
  if (!line.trim()) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  const message = asMessage(parsed);
  if (!message) {
    write({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
    return;
  }
  if (isRequest(message)) {
    void handleRequest(message);
    return;
  }
  if (typeof message.method === "string" && message.method !== "notifications/initialized") {
    void forward(message).catch(() => undefined);
  }
}

createInterface({ input: process.stdin }).on("line", handle);
process.stdin.on("end", () => process.exit(0));
