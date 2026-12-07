import { describe, expect, it } from "vitest";
import { type AgentRequest, refusal } from "./request-guard";

const door = { port: 41234, token: "s3cret-token" };

const request = (
  headers: AgentRequest["headers"],
  overrides: Partial<AgentRequest> = {},
): AgentRequest => ({
  method: "POST",
  url: "/mcp",
  headers: { host: "127.0.0.1:41234", authorization: "Bearer s3cret-token", ...headers },
  ...overrides,
});

describe("refusal", () => {
  it("lets a local call with the right token through", () => {
    expect(refusal(request({}), door)).toBeNull();
    expect(refusal(request({ host: "localhost:41234" }), door)).toBeNull();
  });

  it("refuses a call without the token or with a wrong one", () => {
    expect(refusal(request({ authorization: undefined }), door)?.status).toBe(401);
    expect(refusal(request({ authorization: "Bearer wrong" }), door)?.status).toBe(401);
    expect(refusal(request({ authorization: "s3cret-token" }), door)?.status).toBe(401);
    expect(refusal(request({ authorization: "Bearer " }), door)?.status).toBe(401);
  });

  it("refuses anything a web page could send", () => {
    expect(refusal(request({ origin: "http://127.0.0.1:41234" }), door)?.status).toBe(403);
    expect(refusal(request({ origin: "null" }), door)?.status).toBe(403);
    expect(refusal(request({ "sec-fetch-site": "cross-site" }), door)?.status).toBe(403);
    expect(refusal(request({ referer: "https://example.com/" }), door)?.status).toBe(403);
  });

  it("refuses a host name other than this machine on this port", () => {
    expect(refusal(request({ host: "evil.example:41234" }), door)?.status).toBe(421);
    expect(refusal(request({ host: "127.0.0.1:9999" }), door)?.status).toBe(421);
    expect(refusal(request({ host: undefined }), door)?.status).toBe(421);
    expect(refusal(request({ host: ["127.0.0.1:41234", "x"] }), door)?.status).toBe(421);
  });

  it("answers the hello without the token, but never to a web page or a foreign host", () => {
    const hello = { method: "GET", url: "/hello?nonce=abcdefghijklmnopqrstuv" };
    expect(refusal(request({ authorization: undefined }, hello), door)).toBeNull();
    expect(refusal(request({ origin: "https://evil.example" }, hello), door)?.status).toBe(403);
    expect(refusal(request({ host: "evil.example:41234" }, hello), door)?.status).toBe(421);
    expect(refusal(request({}, { method: "GET", url: "/hello" }), door)?.status).toBe(400);
    expect(
      refusal(request({ authorization: undefined }, { method: "POST", url: "/hello" }), door)
        ?.status,
    ).toBe(401);
  });

  it("only serves the agent path", () => {
    expect(refusal(request({}, { url: "/" }), door)?.status).toBe(404);
    expect(refusal(request({}, { url: "/mcp?x=1" }), door)).toBeNull();
    expect(refusal(request({}, { method: "PUT" }), door)?.status).toBe(405);
  });
});
