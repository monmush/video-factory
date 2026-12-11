import { balanceCheckOf } from "../shared/balance-check";
import {
  type PaidPeriod,
  quiet,
  startedPeriod,
  withCharge,
  withExpired,
  withFailed,
  withNotSent,
  withSending,
  withSent,
} from "../shared/paid-period";
import { CANCEL_GRACE_MS, deadlineMs, type RequestKind } from "../shared/request-deadline";
import { record } from "./activity";
import { readBalanceUsd } from "./balances";
import { neverThrow } from "./never-throw";
import { providerMode } from "./providers";

const QUIET_BEFORE_END_MS = 2 * 60_000;

let period: PaidPeriod | null = null;
let balanceBefore: Promise<number | null> = Promise.resolve(null);
let ending: ReturnType<typeof setTimeout> | null = null;

async function endPeriod() {
  const closing = period;
  const before = balanceBefore;
  period = null;
  ending = null;
  if (!closing || closing.uncertain) return;
  const endedAt = new Date().toISOString();
  const check = balanceCheckOf({
    beforeUsd: await before,
    afterUsd: await readBalanceUsd(),
    recordedUsd: closing.recordedUsd,
    startedAt: closing.startedAt,
    endedAt,
  });
  if (check) record({ name: "balance-check", ...check });
}

function change(next: (current: PaidPeriod) => PaidPeriod) {
  neverThrow(() => {
    if (!period) return;
    period = withExpired(next(period), Date.now());
    if (ending) clearTimeout(ending);
    ending = quiet(period) ? setTimeout(() => void endPeriod(), QUIET_BEFORE_END_MS) : null;
  });
}

export function paidSending() {
  neverThrow(() => {
    if (!period && providerMode() === "live") {
      period = startedPeriod(new Date().toISOString());
      balanceBefore = readBalanceUsd();
    }
  });
  change(withSending);
}

export const paidSent = (requestId: string, kind: RequestKind) =>
  change((p) => withSent(p, requestId, Date.now() + deadlineMs(kind) + CANCEL_GRACE_MS));

export const paidNotSent = (mayHaveReachedProvider: boolean) =>
  change((p) => withNotSent(p, mayHaveReachedProvider));

export const paidCharged = (requestId: string, usd: number | null) =>
  change((p) => withCharge(p, requestId, usd));

export const paidFailed = (requestId: string) => change((p) => withFailed(p, requestId));
