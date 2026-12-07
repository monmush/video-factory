import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { listenerIsApp, nonceOf, proofFor } from "./proof";

const TOKEN = "the-real-token";

interface Heard {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage["headers"];
  body: string;
}

const servers: Server[] = [];

async function listen(answer: (req: IncomingMessage, res: ServerResponse) => void) {
  const heard: Heard[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      heard.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      answer(req, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as AddressInfo).port, heard };
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe("proving the listener is M5 Studio before sending anything secret", () => {
  it("gives another program on the recorded port neither the token nor a request", async () => {
    const other = await listen((_req, res) => res.writeHead(200).end('{"proof":"guess"}'));
    expect(await listenerIsApp({ port: other.port, token: TOKEN })).toBe(false);
    expect(other.heard).toHaveLength(1);
    const [hello] = other.heard;
    expect(hello?.method).toBe("GET");
    expect(hello?.body).toBe("");
    expect(JSON.stringify(hello)).not.toContain(TOKEN);
  });

  it("accepts only an answer made with the same token", async () => {
    const app = await listen((req, res) =>
      res.writeHead(200).end(JSON.stringify({ proof: proofFor(TOKEN, nonceOf(req.url) ?? "") })),
    );
    expect(await listenerIsApp({ port: app.port, token: TOKEN })).toBe(true);
    expect(await listenerIsApp({ port: app.port, token: "an-older-token" })).toBe(false);
  });

  it("treats a port nobody listens on as closed", async () => {
    const gone = await listen((_req, res) => res.end());
    const port = gone.port;
    await new Promise<void>((resolve) => servers.pop()?.close(() => resolve()));
    expect(await listenerIsApp({ port, token: TOKEN })).toBe(false);
  });
});
