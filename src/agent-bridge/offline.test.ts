import { describe, expect, it } from "vitest";
import { OPEN_THE_APP, offlineReply } from "./offline";

const ask = (method: string, params?: Record<string, unknown>) =>
  ({ jsonrpc: "2.0", id: 7, method, ...(params ? { params } : {}) }) as const;

describe("the bridge while M5 Studio is closed", () => {
  const saved = { instructions: "Cách dùng", tools: [{ name: "list_series" }] };

  it("still starts, so Claude does not show a broken connection", () => {
    const reply = offlineReply(ask("initialize", { protocolVersion: "2025-11-25" }), saved);
    expect(reply).toMatchObject({
      id: 7,
      result: { protocolVersion: "2025-11-25", instructions: "Cách dùng" },
    });
  });

  it("lists the tools the app offered last time", () => {
    expect(offlineReply(ask("tools/list"), saved)).toMatchObject({
      result: { tools: [{ name: "list_series" }] },
    });
    expect(offlineReply(ask("tools/list"), null)).toMatchObject({ result: { tools: [] } });
  });

  it("answers a tool call with one sentence asking to open the app", () => {
    expect(offlineReply(ask("tools/call", { name: "list_series" }), saved)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      result: { content: [{ type: "text", text: OPEN_THE_APP }], isError: true },
    });
  });
});
