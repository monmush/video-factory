import type { ActivityRecord } from "./activity";

export const MISMATCH_MIN_USD = 0.2;
export const MISMATCH_MIN_SHARE_OF_DROP = 0.1;

export interface BalanceCheck {
  beforeUsd: number;
  afterUsd: number;
  recordedUsd: number;
  startedAt: string;
  endedAt: string;
}

export interface PeriodReadings {
  beforeUsd: number | null;
  afterUsd: number | null;
  recordedUsd: number;
  startedAt: string;
  endedAt: string;
}

export function balanceCheckOf(readings: PeriodReadings): BalanceCheck | null {
  const { beforeUsd, afterUsd } = readings;
  if (beforeUsd === null || afterUsd === null) return null;
  if (afterUsd > beforeUsd) return null;
  return { ...readings, beforeUsd, afterUsd };
}

export const balanceDropUsd = (check: Pick<BalanceCheck, "beforeUsd" | "afterUsd">) =>
  check.beforeUsd - check.afterUsd;

export function balanceMismatch(
  check: Pick<BalanceCheck, "beforeUsd" | "afterUsd" | "recordedUsd">,
): boolean {
  const drop = balanceDropUsd(check);
  const gap = Math.abs(drop - check.recordedUsd);
  return gap > MISMATCH_MIN_USD && gap > MISMATCH_MIN_SHARE_OF_DROP * drop;
}

export function latestBalanceCheck(records: readonly ActivityRecord[]): BalanceCheck | null {
  let latest: BalanceCheck | null = null;
  for (const record of records) {
    if (record.name !== "balance-check") continue;
    if (!latest || record.endedAt.localeCompare(latest.endedAt) >= 0) {
      const { beforeUsd, afterUsd, recordedUsd, startedAt, endedAt } = record;
      latest = { beforeUsd, afterUsd, recordedUsd, startedAt, endedAt };
    }
  }
  return latest;
}
