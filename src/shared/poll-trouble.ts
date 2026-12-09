import { answeredByTheServer, isNetworkError } from "./net-error";

export type PollTroubleVerdict = "wait-offline" | "poll-later" | "local-failure" | "deadline";

const REACHED_LATELY_MS = 60_000;

export interface PollMoment {
  overdue: boolean;
  providerReachedAtMs: number | null;
  nowMs: number;
}

const reachedLately = ({ providerReachedAtMs, nowMs }: PollMoment) =>
  providerReachedAtMs !== null && nowMs - providerReachedAtMs < REACHED_LATELY_MS;

export function pollTroubleVerdict(error: unknown, moment: PollMoment): PollTroubleVerdict {
  const network = isNetworkError(error);
  const providerUnreachable = network && !answeredByTheServer(error) && !reachedLately(moment);
  if (providerUnreachable) return "wait-offline";
  if (moment.overdue) return "deadline";
  return network ? "poll-later" : "local-failure";
}
