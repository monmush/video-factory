import { describe, expect, it } from "vitest";
import { boardFromFile } from "./board";

const script = { id: "s1", title: "Ấm trà nhạt", lines: [], status: "ready" };

describe("boardFromFile", () => {
  it("opens a file written without a chat history, keeping its scripts", () => {
    const board = boardFromFile({ version: 1, scripts: [script] });
    expect(board.messages).toEqual([]);
    expect(board.scripts).toEqual([script]);
  });

  it("opens a file written without scripts, keeping the chat and its agent", () => {
    const agent = { sessionId: "a1", started: true, model: "default" };
    const message = { id: "m1", role: "user", text: "làm 1 video", at: "2026-11-30" };
    const board = boardFromFile({ messages: [message], agent });
    expect(board.scripts).toEqual([]);
    expect(board.messages).toEqual([message]);
    expect(board.agent).toEqual(agent);
  });

  it("treats a file that holds no board at all as an empty board", () => {
    expect(boardFromFile(null)).toEqual({ version: 1, scripts: [], messages: [] });
  });
});
