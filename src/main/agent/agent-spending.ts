import { readFileSync } from "node:fs";
import type { AgentSpending } from "../../shared/ipc";
import { dataFile, writeJsonAtomic } from "../paths";
import { readSettings, writeSettings } from "../settings";
import type { SpendGuard } from "./outside-dispatch";
import { quoteBook } from "./quotes";
import { type DaySpent, spendLimit } from "./spend-limit";

const FILE = "agent-spending.json";
const MAX_DAILY_LIMIT_USD = 10000;

function load(): DaySpent | null {
  try {
    const saved = JSON.parse(readFileSync(dataFile(FILE), "utf8")) as Partial<DaySpent>;
    return typeof saved.day === "string" && typeof saved.usd === "number" && saved.usd >= 0
      ? { day: saved.day, usd: saved.usd }
      : null;
  } catch {
    return null;
  }
}

let writing = Promise.resolve();

function save(spent: DaySpent) {
  writing = writing
    .then(() => writeJsonAtomic(dataFile(FILE), spent))
    .catch((error) => console.error("[agent] could not save today's agent spending", error));
}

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
  const { limit, spent } = spendGuard().limit.state();
  return { limitUsd: limit, spentUsd: spent };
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
