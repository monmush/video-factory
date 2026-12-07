import { createHash, timingSafeEqual } from "node:crypto";
import { HELLO_PATH, nonceOf, validNonce } from "../../agent-bridge/proof";

export const AGENT_PATH = "/mcp";

export interface AgentRequest {
  method: string | undefined;
  url: string | undefined;
  headers: Record<string, string | string[] | undefined>;
}

export interface AgentDoor {
  port: number;
  token: string;
}

export type Refusal = { status: 400 | 401 | 403 | 404 | 405 | 421; reason: string };

const ALLOWED_METHODS = new Set(["POST", "GET", "DELETE"]);
const BROWSER_ONLY_HEADERS = ["origin", "referer", "sec-fetch-site", "sec-fetch-mode"];

const single = (value: string | string[] | undefined) =>
  Array.isArray(value) ? (value.length === 1 ? value[0] : undefined) : value;

const digest = (text: string) => createHash("sha256").update(text).digest();

const sameSecret = (given: string, expected: string) =>
  timingSafeEqual(digest(given), digest(expected));

const pathOf = (url: string | undefined) => (url ?? "").split("?")[0];

export const isHello = (request: AgentRequest) =>
  request.method === "GET" && pathOf(request.url) === HELLO_PATH;

export function refusal(request: AgentRequest, door: AgentDoor): Refusal | null {
  if (BROWSER_ONLY_HEADERS.some((name) => request.headers[name] !== undefined)) {
    return { status: 403, reason: "browser" };
  }
  const host = single(request.headers.host);
  if (host !== `127.0.0.1:${door.port}` && host !== `localhost:${door.port}`) {
    return { status: 421, reason: "host" };
  }
  if (isHello(request)) {
    return validNonce(nonceOf(request.url)) ? null : { status: 400, reason: "nonce" };
  }
  const auth = single(request.headers.authorization);
  const token = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  if (!token || !sameSecret(token, door.token)) return { status: 401, reason: "token" };
  if (pathOf(request.url) !== AGENT_PATH) return { status: 404, reason: "path" };
  if (!ALLOWED_METHODS.has(request.method ?? "")) return { status: 405, reason: "method" };
  return null;
}
