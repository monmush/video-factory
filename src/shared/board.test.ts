import { describe, expect, it } from "vitest";
import {
  boardFromFile,
  nearestNumbers,
  numberScripts,
  scriptNumber,
  settleCutOffReply,
} from "./board";
import type { ChatMessage, Script } from "./ipc";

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

const card = (id: string, fields: Partial<Script> = {}) =>
  ({ id, title: `Kịch bản ${id}`, pinned: false, deletedAt: null, ...fields }) as Script;
const numbers = (scripts: Script[]) => Object.fromEntries(scripts.map((s) => [s.id, s.number]));

describe("script numbers", () => {
  it("numbers an old board the way its cards were numbered on screen, pinned cards first", () => {
    const board = boardFromFile({
      scripts: [
        card("a"),
        card("gone", { deletedAt: "2026-12-01" }),
        card("b"),
        card("pinned", { pinned: true }),
      ],
    });
    expect(numbers(board.scripts)).toEqual({ pinned: 1, a: 2, b: 3, gone: 4 });
  });

  it("keeps every number when cards move, are pinned or deleted, and gives a new card the next unused number", () => {
    const scripts = boardFromFile({ scripts: [card("a"), card("b"), card("c")] }).scripts;
    const [a, b, c] = scripts as [Script, Script, Script];
    c.deletedAt = "2026-12-09";
    a.pinned = true;
    scripts.reverse();
    scripts.splice(1, 0, card("copy-of-a"));
    numberScripts(scripts);
    expect(numbers(scripts)).toEqual({ a: 1, b: 2, c: 3, "copy-of-a": 4 });
    expect(scriptNumber(b)).toBe(2);
  });

  it("names the cards closest to a number that does not exist", () => {
    const scripts = [1, 2, 5, 9].map((n) => card(`s${n}`, { number: n }));
    expect(nearestNumbers(scripts, 4).map(scriptNumber)).toEqual([1, 2, 5]);
  });
});

describe("settleCutOffReply", () => {
  it("stops the spinner of a step the reply was still running when the app closed", () => {
    const reply: ChatMessage = {
      id: "r1",
      role: "assistant",
      text: "",
      pending: true,
      at: "2026-12-09",
      parts: [
        { type: "tool", id: "t1", name: "read_script", label: "Đọc #3", status: "done" },
        {
          type: "tool",
          id: "t2",
          name: "add_scripts",
          label: "Viết 1 kịch bản mới",
          status: "running",
        },
      ],
    };
    settleCutOffReply(reply);
    expect(reply.pending).toBe(false);
    expect(reply.outcome).toBe("stopped");
    expect(reply.parts?.some((p) => p.type === "tool" && p.status === "running")).toBe(false);
  });
});
