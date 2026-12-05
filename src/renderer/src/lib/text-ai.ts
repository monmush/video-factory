import type { AiStatus } from "@shared/ipc";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

let lastKnown: AiStatus | null = null;

const refreshStatus = (): Promise<AiStatus | null> =>
  api.invoke("ai:status").then(
    (status) => {
      lastKnown = status;
      return status;
    },
    () => {
      lastKnown = null;
      return null;
    },
  );

void refreshStatus();

const paidOf = (status: AiStatus | null): boolean => status?.textProvider !== "claude-code";
const accountOf = (status: AiStatus | null): string | null => status?.claudeCode.account ?? null;

function useAiStatus(): [AiStatus | null, () => void] {
  const [status, setStatus] = useState(lastKnown);
  const mounted = useRef(true);
  const refresh = useCallback(() => {
    void refreshStatus().then((now) => mounted.current && setStatus(now));
  }, []);
  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);
  return [status, refresh];
}

export function usePaidTextAi(): boolean {
  const [status] = useAiStatus();
  return paidOf(status);
}

export function useClaudeAccount(): [string | null, () => void] {
  const [status, refresh] = useAiStatus();
  return [accountOf(status), refresh];
}
