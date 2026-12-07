import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { request } from "node:http";

export const HELLO_PATH = "/hello";

const PROOF_TIMEOUT_MS = 2_000;
const MAX_ANSWER_BYTES = 1_024;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;

export interface Door {
  port: number;
  token: string;
}

export const proofFor = (token: string, nonce: string) =>
  createHmac("sha256", token).update(`m5-studio:${nonce}`).digest("base64url");

export const validNonce = (nonce: string | null): nonce is string =>
  nonce !== null && NONCE.test(nonce);

export const nonceOf = (url: string | undefined): string | null =>
  new URL(url ?? "/", "http://127.0.0.1").searchParams.get("nonce");

function sameProof(given: unknown, expected: string) {
  if (typeof given !== "string" || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function isDoor(value: unknown): value is Door {
  const door = value as Partial<Door> | null;
  return (
    typeof door === "object" &&
    door !== null &&
    Number.isInteger(door.port) &&
    typeof door.token === "string" &&
    door.token.length > 0
  );
}

export function listenerIsApp(door: Door): Promise<boolean> {
  const nonce = randomBytes(24).toString("base64url");
  return new Promise((resolve) => {
    const req = request(
      {
        host: "127.0.0.1",
        port: door.port,
        path: `${HELLO_PATH}?nonce=${nonce}`,
        method: "GET",
        timeout: PROOF_TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES) req.destroy();
          else chunks.push(chunk);
        });
        res.on("end", () => {
          if (res.statusCode !== 200) return resolve(false);
          try {
            const answer = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              proof?: unknown;
            };
            resolve(sameProof(answer.proof, proofFor(door.token, nonce)));
          } catch {
            resolve(false);
          }
        });
        res.on("error", () => resolve(false));
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}
