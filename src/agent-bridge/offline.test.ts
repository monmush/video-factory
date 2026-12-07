import { describe, expect, it } from "vitest";
import {
  asMessage,
  lostReply,
  OPEN_THE_APP,
  OUTCOME_UNKNOWN,
  offlineReply,
  unansweredReply,
} from "./offline";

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

describe("the bridge never leaves Claude waiting or stops", () => {
  const saved = {
    tools: [
      { name: "list_series", annotations: { readOnlyHint: true } },
      { name: "edit_lines", annotations: { readOnlyHint: false } },
    ],
  };
  const call = (name: string) => ask("tools/call", { name, arguments: {} });

  it("ignores lines that are not a JSON-RPC object instead of failing on them", () => {
    for (const value of [null, 3, "x", [], { id: {} }, { method: 1 }, { params: [] }]) {
      expect(asMessage(value)).toBeNull();
    }
    expect(asMessage({ jsonrpc: "2.0", id: 1, method: "ping" })).not.toBeNull();
  });

  it("says the outcome is unknown when the app goes away during a change", () => {
    expect(lostReply(call("edit_lines"), saved)).toMatchObject({
      id: 7,
      result: { content: [{ text: OUTCOME_UNKNOWN }], isError: true },
    });
    expect(lostReply(call("a_tool_it_never_saw"), saved)).toMatchObject({
      result: { content: [{ text: OUTCOME_UNKNOWN }] },
    });
    expect(lostReply(call("list_series"), saved)).toMatchObject({
      result: { content: [{ text: OPEN_THE_APP }] },
    });
  });

  it("answers a request the app left without a reply", () => {
    expect(unansweredReply(call("edit_lines"), saved)).toMatchObject({
      id: 7,
      result: { content: [{ text: OUTCOME_UNKNOWN }], isError: true },
    });
    expect(unansweredReply(ask("tools/list"), saved)).toMatchObject({ id: 7, error: {} });
  });
});
