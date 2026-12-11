export type ClipRates = Readonly<Record<string, number>>;

export const NO_MEASURED_RATES: ClipRates = {};

export const RECENT_BILLS_PER_ENDPOINT = 5;

export interface ClipBill {
  endpoint: string;
  usd: number;
  seconds: number;
  at: string;
}

export interface PricedSide {
  endpoint: string;
  usdPerSec: number;
}

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

const newestFirst = (a: ClipBill, b: ClipBill) => b.at.localeCompare(a.at);

export function measuredClipRates(bills: readonly ClipBill[]): ClipRates {
  const byEndpoint = new Map<string, ClipBill[]>();
  for (const bill of bills) {
    if (!(bill.usd > 0 && bill.seconds > 0)) continue;
    byEndpoint.set(bill.endpoint, [...(byEndpoint.get(bill.endpoint) ?? []), bill]);
  }
  const rates: Record<string, number> = {};
  for (const [endpoint, list] of byEndpoint) {
    const recent = [...list].sort(newestFirst).slice(0, RECENT_BILLS_PER_ENDPOINT);
    const rate = median(recent.map((bill) => bill.usd / bill.seconds));
    if (rate !== null) rates[endpoint] = rate;
  }
  return rates;
}

export const isMeasured = (side: Pick<PricedSide, "endpoint">, rates: ClipRates) =>
  rates[side.endpoint] !== undefined;

export const clipUsdPerSec = (side: PricedSide, rates: ClipRates) =>
  rates[side.endpoint] ?? side.usdPerSec;
