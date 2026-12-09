import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { AgentToolEvent } from "../../shared/activity";
import {
  callOutside,
  listed,
  NO_SUCH_TOOL,
  type OutsideEntry,
  type OutsideResult,
  type SpendGuard,
} from "./outside-dispatch";
import { SOMETHING_WENT_WRONG } from "./outside-policy";
import { notePaidSubmission, PAID_FROM_OUTSIDE } from "./outside-work";
import { QUOTE_LIFETIME_MS, quoteBook } from "./quotes";
import { type StoredSpent, spendLimit, UNREADABLE_TEXT, UNSAVED_TEXT } from "./spend-limit";

function guardFor(
  limitUsd = 50,
  clock = { ms: Date.UTC(2026, 11, 7, 3) },
  stored: { spent: StoredSpent; failing?: boolean } = { spent: null },
) {
  const guard: SpendGuard = {
    quotes: quoteBook(() => clock.ms),
    limit: spendLimit({
      limitUsd: () => limitUsd,
      now: () => new Date(clock.ms),
      store: {
        load: () => stored.spent,
        save: async (spent) => {
          if (stored.failing) throw new Error("disk full");
          stored.spent = spent;
        },
      },
    }),
  };
  return { guard, clock, stored, saved: () => stored.spent };
}

function paidClient() {
  const reached: string[] = [];
  return {
    reached,
    spend(what: string) {
      notePaidSubmission();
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
    entry("spends_without_price", { cost: "spends" }, () => paid.spend("spends_without_price")),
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
        callOutside(
          tools,
          { name: t.name, args: { number: 1 }, ownTextAi: true, roots: [] },
          guardFor().guard,
        ),
      ),
    );
    await Promise.all(deferred);
    expect(paid.reached).toEqual([]);
    expect(listed(tools).map((t) => t.name)).not.toContain("spends_without_price");
    expect(results[0]).toMatchObject({ isError: true, content: [{ text: NO_SUCH_TOOL }] });
    expect(results[1]).toMatchObject({ isError: true, content: [{ text: PAID_FROM_OUTSIDE }] });
  });

  it("says plainly which argument is wrong", async () => {
    const tools = entries(paidClient(), []);
    const result = await callOutside(
      tools,
      {
        name: "reads",
        args: { number: "two" },
        ownTextAi: true,
        roots: [],
      },
      guardFor().guard,
    );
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
    const result = await callOutside(
      [tool],
      {
        name: "update_series",
        args: { direction: { tone: "quá dài rồi" } },
        ownTextAi: true,
        roots: [],
      },
      guardFor().guard,
    );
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
    const result = await callOutside(
      [tool],
      {
        name: "change_product",
        args: {},
        ownTextAi: true,
        roots: [],
      },
      guardFor().guard,
    );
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

function paidTool(paid: ReturnType<typeof paidClient>, deferred: Promise<void>[]) {
  const state = { value: "v1", usd: 6, fails: false, failsAfterSubmitting: false };
  const tool: OutsideEntry = {
    name: "make_video",
    description: "",
    shape: { number: z.number().int().min(1) },
    cost: "spends",
    reach: "outside",
    async price({ number }) {
      return { what: `Video #${number}`, usd: state.usd, state: state.value };
    },
    async call({ number }) {
      if (state.fails) throw new Error("Chưa tạo được video này.");
      paid.spend(`video ${number}`);
      if (state.failsAfterSubmitting) throw new Error("Mất kết nối.");
      deferred.push(later(() => paid.spend(`video ${number} later`)));
      return { kind: "text", text: "Đã bắt đầu." };
    },
  };
  return { tool, state };
}

const textOf = (result: OutsideResult) =>
  result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");

const tokenIn = (result: OutsideResult) => /quote "([^"]+)"/.exec(textOf(result))?.[1];

describe("paid work an outside agent starts", () => {
  const call = (tools: OutsideEntry[], guard: SpendGuard, args: Record<string, unknown>) =>
    callOutside(tools, { name: "make_video", args, ownTextAi: true, roots: [] }, guard);

  it("starts only with the quote it was given, once, and never from a free tool", async () => {
    const paid = paidClient();
    const deferred: Promise<void>[] = [];
    const { tool } = paidTool(paid, deferred);
    const free = entries(paid, deferred).filter((e) => e.cost === "free");
    const { guard } = guardFor();
    const tools = [tool, ...free];

    const quoted = await call(tools, guard, { number: 1 });
    expect(paid.reached).toEqual([]);
    expect(textOf(quoted)).toContain("$6.00");
    const token = tokenIn(quoted);
    expect(token).toBeTruthy();

    const [started] = await Promise.all([
      call(tools, guard, { number: 1, quote: token }),
      ...free.map((f) =>
        callOutside(
          tools,
          { name: f.name, args: { number: 1 }, ownTextAi: true, roots: [] },
          guard,
        ),
      ),
    ]);
    await Promise.all(deferred);
    expect(started.isError).toBeUndefined();
    expect(paid.reached.sort()).toEqual(["video 1", "video 1 later"]);

    const again = await call(tools, guard, { number: 1, quote: token });
    expect(again.isError).toBe(true);
    expect(await call(tools, guard, { number: 1, quote: "made-up" })).toMatchObject({
      isError: true,
    });
    await Promise.all(deferred);
    expect(paid.reached).toHaveLength(2);
  });

  it("refuses a quote for other arguments, after it expires, or once the state changed", async () => {
    const paid = paidClient();
    const { tool, state } = paidTool(paid, []);
    const { guard, clock } = guardFor();

    const forOne = tokenIn(await call([tool], guard, { number: 1 }));
    expect(await call([tool], guard, { number: 2, quote: forOne })).toMatchObject({
      isError: true,
    });

    clock.ms += QUOTE_LIFETIME_MS + 1;
    expect(await call([tool], guard, { number: 1, quote: forOne })).toMatchObject({
      isError: true,
    });

    const fresh = tokenIn(await call([tool], guard, { number: 1 }));
    state.value = "v2";
    state.usd = 9;
    const changed = await call([tool], guard, { number: 1, quote: fresh });
    expect(changed.isError).toBe(true);
    expect(textOf(changed)).toContain("$9.00");
    expect(paid.reached).toEqual([]);
  });

  it("keeps agent spending within the daily limit, across a restart, until the next day", async () => {
    const paid = paidClient();
    const { tool } = paidTool(paid, []);
    const { guard, clock, saved } = guardFor(10);
    const first = tokenIn(await call([tool], guard, { number: 1 }));
    const second = tokenIn(await call([tool], guard, { number: 2 }));
    await call([tool], guard, { number: 1, quote: first });
    const over = await call([tool], guard, { number: 2, quote: second });
    expect(over.isError).toBe(true);
    expect(textOf(over)).toContain("$10.00");
    expect(paid.reached).toEqual(["video 1"]);

    const restarted: SpendGuard = {
      quotes: guard.quotes,
      limit: spendLimit({
        limitUsd: () => 10,
        now: () => new Date(clock.ms),
        store: { load: saved, save: async () => undefined },
      }),
    };
    expect(tokenIn(await call([tool], restarted, { number: 2 }))).toBeUndefined();

    clock.ms += 24 * 60 * 60 * 1000;
    const nextDay = tokenIn(await call([tool], restarted, { number: 2 }));
    await call([tool], restarted, { number: 2, quote: nextDay });
    expect(paid.reached).toEqual(["video 1", "video 2"]);
  });

  it("starts nothing when the operator set the limit to zero", async () => {
    const paid = paidClient();
    const { tool } = paidTool(paid, []);
    const { guard } = guardFor(0);
    const quoted = await call([tool], guard, { number: 1 });
    expect(tokenIn(quoted)).toBeUndefined();
    expect(textOf(quoted)).toContain("tắt");
    expect(paid.reached).toEqual([]);
  });

  it("gives the limit back when the start fails", async () => {
    const paid = paidClient();
    const { tool, state } = paidTool(paid, []);
    const { guard } = guardFor(10);
    state.fails = true;
    const failing = tokenIn(await call([tool], guard, { number: 1 }));
    expect(await call([tool], guard, { number: 1, quote: failing })).toMatchObject({
      isError: true,
    });
    expect(guard.limit.state().left).toBe(10);
  });

  it("keeps the amount counted when the work failed after the provider was paid", async () => {
    const paid = paidClient();
    const { tool, state } = paidTool(paid, []);
    const { guard } = guardFor(10);
    state.failsAfterSubmitting = true;
    const token = tokenIn(await call([tool], guard, { number: 1 }));
    expect(await call([tool], guard, { number: 1, quote: token })).toMatchObject({
      isError: true,
    });
    expect(paid.reached).toEqual(["video 1"]);
    expect(guard.limit.state().left).toBe(4);
  });

  it("starts nothing when the amount cannot be written down first", async () => {
    const paid = paidClient();
    const { tool } = paidTool(paid, []);
    const { guard, stored } = guardFor(10);
    const token = tokenIn(await call([tool], guard, { number: 1 }));
    stored.failing = true;
    const refused = await call([tool], guard, { number: 1, quote: token });
    expect(textOf(refused)).toBe(UNSAVED_TEXT);
    expect(paid.reached).toEqual([]);
    expect(guard.limit.state().left).toBe(10);
  });

  it("refuses all agent spending while the spent file cannot be read", async () => {
    const paid = paidClient();
    const { tool } = paidTool(paid, []);
    const { guard, saved } = guardFor(10, undefined, { spent: "unreadable" });
    const quoted = await call([tool], guard, { number: 1 });
    expect(tokenIn(quoted)).toBeUndefined();
    expect(textOf(quoted)).toContain(UNREADABLE_TEXT);
    expect(saved()).toBe("unreadable");
    await guard.limit.startOver();
    expect(tokenIn(await call([tool], guard, { number: 1 }))).toBeTruthy();
  });
});

describe("what is written down about each call from outside", () => {
  const noted = () => {
    const events: AgentToolEvent[] = [];
    return { events, note: (event: AgentToolEvent) => events.push(event) };
  };
  const callNoted = (
    tools: OutsideEntry[],
    guard: SpendGuard,
    note: (event: AgentToolEvent) => void,
    name: string,
    args: unknown,
  ) => callOutside(tools, { name, args, ownTextAi: true, roots: [] }, guard, note);

  it("writes one event per call with what came of it", async () => {
    const paid = paidClient();
    const { tool, state } = paidTool(paid, []);
    const tools = [tool, ...entries(paid, [])];
    const { guard } = guardFor();
    const { events, note } = noted();

    await callNoted(tools, guard, note, "reads", { number: 1, session: "s1" });
    await callNoted(tools, guard, note, "no_such", {});
    await callNoted(tools, guard, note, "reads", { number: "two" });
    const quoted = await callNoted(tools, guard, note, "make_video", { number: 1 });
    await callNoted(tools, guard, note, "make_video", { number: 1, quote: tokenIn(quoted) });
    state.fails = true;
    const failing = await callNoted(tools, guard, note, "make_video", { number: 2 });
    await callNoted(tools, guard, note, "make_video", { number: 2, quote: tokenIn(failing) });

    expect(events.map((e) => [e.tool, e.outcome, e.usd])).toEqual([
      ["reads", "done", undefined],
      ["no_such", "no-such-tool", undefined],
      ["reads", "refused", undefined],
      ["make_video", "quoted", 6],
      ["make_video", "done", 6],
      ["make_video", "quoted", 6],
      ["make_video", "failed", 6],
    ]);
    expect(events[0]).toMatchObject({ sessionId: "s1", args: { number: 1, session: "s1" } });
    expect(events[2]?.error).toContain("number");
    expect(events[6]?.error).toBe("Chưa tạo được video này.");
    expect(events.every((e) => !("quote" in e.args))).toBe(true);
  });

  it("keeps the call answering when writing it down fails", async () => {
    const tools = entries(paidClient(), []);
    const result = await callNoted(
      tools,
      guardFor().guard,
      () => {
        throw new Error("disk full");
      },
      "reads",
      { number: 1 },
    );
    expect(result).toEqual({ content: [{ type: "text", text: "Đã xong." }] });
  });
});
