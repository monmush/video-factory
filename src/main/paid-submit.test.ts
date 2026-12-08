import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { asOutsideWork, asQuotedWork } from "./agent/outside-work";
import { submitPaid } from "./paid-submit";

function fakeQueue() {
  const sent: string[] = [];
  return {
    sent,
    queue: {
      async submit(endpoint: string, _options: unknown) {
        sent.push(endpoint);
        return { request_id: "r1" };
      },
    },
  };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe("paid submissions", () => {
  it("never reach the provider from outside work, now or later", async () => {
    const fal = fakeQueue();
    await expect(asOutsideWork(() => submitPaid(fal, "video", { input: {} }))).rejects.toThrow();
    await asOutsideWork(
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            submitPaid(fal, "voice", { input: {} }).catch(() => undefined);
            resolve();
          }, 0),
        ),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fal.sent).toEqual([]);
  });

  it("reach it for quoted outside work, and a free step inside it still cannot spend", async () => {
    const fal = fakeQueue();
    const record = { submitted: false };
    await asQuotedWork(record, async () => {
      await submitPaid(fal, "picture", { input: {} });
      await expect(asOutsideWork(() => submitPaid(fal, "voice", { input: {} }))).rejects.toThrow();
    });
    expect(fal.sent).toEqual(["picture"]);
    expect(record.submitted).toBe(true);
  });

  it("are allowed from outside only where a redeemed quote starts the work", () => {
    const opening = sourceFiles(join(__dirname))
      .filter((file) => /asQuotedWork\(/.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(__dirname.length + 1));
    expect(opening).toEqual(["agent/outside-dispatch.ts"]);
  });

  it("reach it for the operator's own work", async () => {
    const fal = fakeQueue();
    await expect(submitPaid(fal, "video", { input: {} })).resolves.toBe("r1");
    expect(fal.sent).toEqual(["video"]);
  });

  it("all go through the guarded submission", () => {
    const direct = sourceFiles(join(__dirname))
      .filter((file) => !file.endsWith("paid-submit.ts"))
      .filter((file) =>
        /\.queue\.submit\(|\.subscribe\(\s*["'`]|fal\.run\(/.test(readFileSync(file, "utf8")),
      );
    expect(direct).toEqual([]);
  });
});
