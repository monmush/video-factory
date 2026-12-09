import { describe, expect, it } from "vitest";
import {
  inChat,
  NEEDS_OWN_AI,
  NOT_OFFERED_OUTSIDE,
  offeredOutside,
  outsideError,
  outsideRefusal,
  outsideText,
} from "./outside-policy";

describe("which tools an outside agent gets", () => {
  it("keeps a tool inside the app unless it says otherwise", () => {
    expect(offeredOutside({ cost: "free" })).toBe(false);
    expect(outsideRefusal({ cost: "spends", reach: "chat" }, true)).toBe(NOT_OFFERED_OUTSIDE);
    expect(offeredOutside({ cost: "free", reach: "chat" })).toBe(false);
    expect(offeredOutside({ cost: "free", reach: "chat-and-outside" })).toBe(true);
  });

  it("runs work on the operator's own AI only while text work is set to their own AI", () => {
    const staging = { cost: "own-ai", reach: "chat-and-outside" } as const;
    expect(outsideRefusal(staging, true)).toBeNull();
    expect(outsideRefusal(staging, false)).toBe(NEEDS_OWN_AI);
  });

  it("refuses a paid step that stages first unless text work is on the operator's own AI", () => {
    const order = { cost: "spends", needsOwnAi: true, reach: "outside" } as const;
    expect(outsideRefusal(order, true)).toBeNull();
    expect(outsideRefusal(order, false)).toBe(NEEDS_OWN_AI);
  });

  it("keeps outside-only tools out of the in-app chat", () => {
    expect(inChat({ cost: "free", reach: "outside" })).toBe(false);
    expect(inChat({ cost: "free" })).toBe(true);
  });
});

describe("what an outside agent may read", () => {
  it("hides paths, provider names and keys in results", () => {
    const text = outsideText(
      "Lưu ở /Users/minh/Library/Application Support/M5 Studio/media/a.png qua fal.ai và ElevenLabs, khóa 1b2c3d4e-1111-2222-3333-444455556666:0123456789abcdef0123",
    );
    expect(text).not.toMatch(/Users|minh|fal|ElevenLabs|0123456789abcdef/i);
    expect(text).toContain("Lưu ở");
  });

  it("hides a path with spaces, a known private folder and stack lines", () => {
    const text = outsideText(
      "Không mở được /Users/someone/Library/Application Support/M5 Studio/a.png\n    at read (x.js:1:2)\nẢnh ở /data/m5/b.png",
      ["/data/m5"],
    );
    expect(text).not.toMatch(/someone|Application Support|M5 Studio\/|at read|\/data\/m5/);
    expect(text).toContain("Không mở được");
  });

  it("keeps model names", () => {
    expect(outsideText("Mô hình Wan 3.0 và GPT Image 2.6")).toBe(
      "Mô hình Wan 3.0 và GPT Image 2.6",
    );
  });

  it("passes the app's own error sentences and replaces internal ones", () => {
    expect(outsideError("Không có kịch bản #9. Bảng có 3 kịch bản.")).toBe(
      "Không có kịch bản #9. Bảng có 3 kịch bản.",
    );
    for (const internal of [
      "ENOENT: no such file or directory, open '/Users/minh/x.json'",
      "TypeError: Cannot read properties of undefined (reading 'id')\n    at run (tools.ts:12:3)",
      "fal request failed: 401",
      '[{"code":"too_small","path":["numbers"]}]',
      "",
    ]) {
      const shown = outsideError(internal);
      expect(shown).not.toMatch(/ENOENT|Users|TypeError|fal|code/);
      expect(shown.length).toBeGreaterThan(0);
    }
  });
});
