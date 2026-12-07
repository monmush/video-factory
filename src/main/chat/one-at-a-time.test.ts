import { describe, expect, it } from "vitest";
import { oneAtATime } from "./one-at-a-time";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function board() {
  let lines = ["một", "hai", "ba"];
  return {
    read: async () => {
      await tick();
      return [...lines];
    },
    write: async (next: string[]) => {
      await tick();
      lines = next;
    },
    now: () => lines,
  };
}

const editLine = (b: ReturnType<typeof board>, index: number, text: string) => async () => {
  const lines = await b.read();
  lines[index] = text;
  await b.write(lines);
};

describe("changing a session's scripts one call at a time", () => {
  it("keeps both of two edits sent at once to different lines", async () => {
    const b = board();
    const changes = oneAtATime();
    await Promise.all([
      changes("session", editLine(b, 0, "MỘT")),
      changes("session", editLine(b, 2, "BA")),
    ]);
    expect(b.now()).toEqual(["MỘT", "hai", "BA"]);
  });

  it("lets the next call run after one fails", async () => {
    const changes = oneAtATime();
    const failing = changes("session", async () => {
      throw new Error("Không có kịch bản #9");
    });
    await expect(failing).rejects.toThrow("#9");
    await expect(changes("session", async () => "ok")).resolves.toBe("ok");
  });

  it("does not make other sessions wait", async () => {
    const changes = oneAtATime();
    let release = () => {};
    const held = changes("a", () => new Promise<void>((resolve) => (release = resolve)));
    await expect(changes("b", async () => "b")).resolves.toBe("b");
    release();
    await held;
  });
});
