import { describe, expect, it } from "vitest";
import { storedArgs } from "./stored-args";

describe("arguments of an outside call as they are written down", () => {
  it("cuts long text, replaces picture data by its length and drops the quote", () => {
    const picture = `data:image/jpeg;base64,${"A".repeat(4000)}`;
    const stored = storedArgs({
      quote: "q-123",
      script: "xin chào ".repeat(100),
      picture,
      raw: "B".repeat(1200),
      bytes: new Uint8Array(42),
      numbers: Array.from({ length: 30 }, (_, i) => i),
      nested: { text: "a b ".repeat(200), keep: true },
      count: 3,
    });
    expect(stored).not.toHaveProperty("quote");
    expect(stored.script).toHaveLength(500);
    expect(String(stored.script).endsWith("…")).toBe(true);
    expect(stored.picture).toBe(`<data ${picture.length} chars>`);
    expect(stored.raw).toBe("<data 1200 chars>");
    expect(stored.bytes).toBe("<binary 42 bytes>");
    expect(stored.numbers).toHaveLength(20);
    expect(stored.nested).toEqual({ text: `${"a b ".repeat(200).slice(0, 499)}…`, keep: true });
    expect(stored.count).toBe(3);
  });

  it("keeps ordinary text whole", () => {
    expect(storedArgs({ title: "Kem chống nắng", session: "s1" })).toEqual({
      title: "Kem chống nắng",
      session: "s1",
    });
  });
});
