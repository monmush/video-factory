import { randomBytes } from "node:crypto";

export const QUOTE_LIFETIME_MS = 15 * 60 * 1000;

export interface Priced {
  what: string;
  usd: number;
  state: string;
}

interface Quote {
  tool: string;
  args: string;
  usd: number;
  state: string;
  expiresAt: number;
}

export type Redeemed =
  | { ok: true }
  | { ok: false; reason: "unknown" | "expired" | "used" | "other-request" }
  | { ok: false; reason: "changed"; usd: number };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const sameMoney = (a: number, b: number) => Math.abs(a - b) < 0.000001;

export function quoteBook(now: () => number = Date.now) {
  const open = new Map<string, Quote>();
  const used = new Set<string>();

  const forget = () => {
    for (const [token, quote] of open) {
      if (quote.expiresAt <= now()) open.delete(token);
    }
  };

  return {
    issue(tool: string, args: unknown, priced: Priced): string {
      forget();
      const token = randomBytes(9).toString("base64url");
      open.set(token, {
        tool,
        args: canonical(args),
        usd: priced.usd,
        state: priced.state,
        expiresAt: now() + QUOTE_LIFETIME_MS,
      });
      return token;
    },

    redeem(token: string, tool: string, args: unknown, priced: Priced): Redeemed {
      if (used.has(token)) return { ok: false, reason: "used" };
      const quote = open.get(token);
      if (!quote) return { ok: false, reason: "unknown" };
      if (quote.expiresAt <= now()) {
        open.delete(token);
        return { ok: false, reason: "expired" };
      }
      if (quote.tool !== tool || quote.args !== canonical(args)) {
        return { ok: false, reason: "other-request" };
      }
      open.delete(token);
      used.add(token);
      if (!sameMoney(quote.usd, priced.usd) || quote.state !== priced.state) {
        return { ok: false, reason: "changed", usd: priced.usd };
      }
      return { ok: true };
    },
  };
}

export type QuoteBook = ReturnType<typeof quoteBook>;

export const PLAN_CHANGED =
  "Tình trạng đã đổi từ lúc báo giá nên chưa làm gì. Gọi lại không có quote để lấy giá mới rồi hỏi người dùng.";

export function assertPlanHolds(
  quoted: Priced | undefined,
  now: Pick<Priced, "usd" | "state">,
): void {
  if (!quoted || quoted.state !== now.state || !sameMoney(quoted.usd, now.usd)) {
    throw new Error(PLAN_CHANGED);
  }
}
