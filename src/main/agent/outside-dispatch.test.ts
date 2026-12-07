import { describe, expect, it } from "vitest";
import { z } from "zod";
import { callOutside, listed, NO_SUCH_TOOL, type OutsideEntry } from "./outside-dispatch";
import { SOMETHING_WENT_WRONG } from "./outside-policy";
import { PAID_FROM_OUTSIDE, refusePaidFromOutside } from "./outside-work";

function paidClient() {
  const reached: string[] = [];
  return {
    reached,
    spend(what: string) {
      refusePaidFromOutside();
      reached.push(what);
    },
  };
}

const later = (work: () => void) =>
  new Promise<void>((resolve) =>
    setTimeout(() => {
      try {
        work();
      } catch {}
      resolve();
    }, 0),
  );

function entries(paid: ReturnType<typeof paidClient>, deferred: Promise<void>[]): OutsideEntry[] {
  const entry = (name: string, terms: Partial<OutsideEntry>, run: () => void): OutsideEntry => ({
    name,
    description: name,
    shape: { number: z.number().int().min(1) },
    cost: "free",
    reach: "outside",
    ...terms,
    async call() {
      run();
      return { kind: "text", text: "Đã xong." };
    },
  });
  return [
    entry("make_video", { cost: "spends" }, () => paid.spend("make_video")),
    entry("labelled_free_but_spends", {}, () => paid.spend("labelled_free_but_spends")),
    entry("starts_paid_work_later", {}, () => {
      deferred.push(later(() => paid.spend("starts_paid_work_later")));
    }),
    entry("stages_on_own_ai", { cost: "own-ai", destructive: true }, () => undefined),
    entry("reads", { readOnly: true }, () => undefined),
  ];
}

describe("what an outside agent can reach through the registered tools", () => {
  it("never reaches a paid client, now or later, even when a tool is mislabelled", async () => {
    const paid = paidClient();
    const deferred: Promise<void>[] = [];
    const tools = entries(paid, deferred);
    const results = await Promise.all(
      tools.map((t) =>
        callOutside(tools, { name: t.name, args: { number: 1 }, ownTextAi: true, roots: [] }),
      ),
    );
    await Promise.all(deferred);
    expect(paid.reached).toEqual([]);
    expect(listed(tools).map((t) => t.name)).not.toContain("make_video");
    expect(results[0]).toMatchObject({ isError: true, content: [{ text: NO_SUCH_TOOL }] });
    expect(results[1]).toMatchObject({ isError: true, content: [{ text: PAID_FROM_OUTSIDE }] });
  });

  it("says plainly which argument is wrong", async () => {
    const tools = entries(paidClient(), []);
    const result = await callOutside(tools, {
      name: "reads",
      args: { number: "two" },
      ownTextAi: true,
      roots: [],
    });
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: "Tham số chưa đúng: number. Xem lại mô tả của công cụ." }],
    });
  });

  it("says which text is too long and by what limit", async () => {
    const tool: OutsideEntry = {
      name: "update_series",
      description: "",
      shape: { direction: z.object({ tone: z.string().max(5).optional() }) },
      cost: "free",
      reach: "outside",
      async call() {
        return { kind: "text", text: "Đã xong." };
      },
    };
    const result = await callOutside([tool], {
      name: "update_series",
      args: { direction: { tone: "quá dài rồi" } },
      ownTextAi: true,
      roots: [],
    });
    expect(result).toMatchObject({
      isError: true,
      content: [
        { text: "Tham số chưa đúng: direction.tone dài quá 5 ký tự. Xem lại mô tả của công cụ." },
      ],
    });
  });

  it("turns an unexpected failure into one plain sentence", async () => {
    const tool: OutsideEntry = {
      name: "change_product",
      description: "",
      shape: {},
      cost: "free",
      reach: "outside",
      async call() {
        throw new Error(
          "ENOENT: no such file or directory, open '/Users/someone/Library/Application Support/M5 Studio/media/x.json'\n    at open (node:fs:1:1)",
        );
      },
    };
    const result = await callOutside([tool], {
      name: "change_product",
      args: {},
      ownTextAi: true,
      roots: [],
    });
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: SOMETHING_WENT_WRONG }],
    });
  });

  it("marks reads as read-only and only changes that replace work as destructive", () => {
    const hints = Object.fromEntries(
      listed(entries(paidClient(), [])).map((t) => [t.name, t.annotations]),
    );
    expect(hints.reads).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(hints.stages_on_own_ai).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(hints.labelled_free_but_spends).toMatchObject({ destructiveHint: false });
  });
});
