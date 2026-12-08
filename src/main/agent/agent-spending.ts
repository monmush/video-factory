import { readFileSync } from "node:fs";
import type { AgentSpending } from "../../shared/ipc";
import { dataFile, writeJsonAtomic } from "../paths";
import { readSettings, writeSettings } from "../settings";
import type { SpendGuard } from "./outside-dispatch";
import { quoteBook } from "./quotes";
import { type DaySpent, type StoredSpent, spendLimit, UNREADABLE } from "./spend-limit";

const FILE = "agent-spending.json";
const MAX_DAILY_LIMIT_USD = 10000;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === "ENOENT";

function load(): StoredSpent {
  let text: string;
  try {
    text = readFileSync(dataFile(FILE), "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    console.error("[agent] could not read today's agent spending", error);
    return UNREADABLE;
  }
  const saved = parsed(text);
  if (saved) return saved;
  console.error("[agent] today's agent spending is not readable");
  return UNREADABLE;
}

function parsed(text: string): DaySpent | null {
  try {
    const saved = JSON.parse(text) as Partial<DaySpent> | null;
    return typeof saved?.day === "string" && typeof saved.usd === "number" && saved.usd >= 0
      ? { day: saved.day, usd: saved.usd }
      : null;
  } catch {
    return null;
  }
}

const save = (spent: DaySpent) => writeJsonAtomic(dataFile(FILE), spent);

const dailyLimitUsd = () => {
  const limit = readSettings().agentDailyLimitUsd;
  return Number.isFinite(limit) && limit >= 0 ? limit : 0;
};

let guard: SpendGuard | null = null;

export function spendGuard(): SpendGuard {
  guard ??= {
    quotes: quoteBook(),
    limit: spendLimit({ limitUsd: dailyLimitUsd, store: { load, save } }),
  };
  return guard;
}

export function agentSpending(): AgentSpending {
  const { limit, spent, unreadable } = spendGuard().limit.state();
  return { limitUsd: limit, spentUsd: spent, unreadable };
}

export async function startSpendingOver(): Promise<AgentSpending> {
  await spendGuard().limit.startOver();
  return agentSpending();
}

export async function setDailyLimit(limitUsd: unknown): Promise<AgentSpending> {
  if (typeof limitUsd !== "number" || !Number.isFinite(limitUsd) || limitUsd < 0) {
    throw new Error("Giới hạn không hợp lệ");
  }
  await writeSettings({
    agentDailyLimitUsd: Math.min(MAX_DAILY_LIMIT_USD, Math.round(limitUsd * 100) / 100),
  });
  return agentSpending();
}
