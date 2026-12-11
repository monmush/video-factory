export interface PaidPeriod {
  startedAt: string;
  sending: number;
  open: Readonly<Record<string, number>>;
  recordedUsd: number;
  uncertain: boolean;
}

export const startedPeriod = (startedAt: string): PaidPeriod => ({
  startedAt,
  sending: 0,
  open: {},
  recordedUsd: 0,
  uncertain: false,
});

export const withSending = (period: PaidPeriod): PaidPeriod => ({
  ...period,
  sending: period.sending + 1,
});

export const withSent = (period: PaidPeriod, requestId: string, expiresMs: number): PaidPeriod => ({
  ...period,
  sending: Math.max(0, period.sending - 1),
  open: { ...period.open, [requestId]: expiresMs },
});

export const withNotSent = (period: PaidPeriod, mayHaveReachedProvider: boolean): PaidPeriod => ({
  ...period,
  sending: Math.max(0, period.sending - 1),
  uncertain: period.uncertain || mayHaveReachedProvider,
});

const without = (open: Readonly<Record<string, number>>, requestId: string) => {
  const { [requestId]: _, ...rest } = open;
  return rest;
};

const sentInPeriod = (period: PaidPeriod, requestId: string) => requestId in period.open;

export function withCharge(period: PaidPeriod, requestId: string, usd: number | null): PaidPeriod {
  if (!sentInPeriod(period, requestId) || usd === null) {
    return { ...period, open: without(period.open, requestId), uncertain: true };
  }
  return {
    ...period,
    open: without(period.open, requestId),
    recordedUsd: period.recordedUsd + usd,
  };
}

export const withFailed = (period: PaidPeriod, requestId: string): PaidPeriod =>
  sentInPeriod(period, requestId) ? { ...period, open: without(period.open, requestId) } : period;

export function withExpired(period: PaidPeriod, nowMs: number): PaidPeriod {
  const expired = Object.entries(period.open).filter(([, expiresMs]) => expiresMs < nowMs);
  if (!expired.length) return period;
  return {
    ...period,
    open: Object.fromEntries(Object.entries(period.open).filter(([, at]) => at >= nowMs)),
    uncertain: true,
  };
}

export const quiet = (period: PaidPeriod) =>
  period.sending === 0 && Object.keys(period.open).length === 0;
