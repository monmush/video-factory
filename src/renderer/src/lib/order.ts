import type { OrderQuote } from "@shared/ipc";
import { useEffect, useState } from "react";
import { api } from "./api";
import { useBoard } from "./board";
import { useVideoJobs } from "./video-jobs";
import { useWorkspace } from "./workspace";

export function useOrderQuote(sessionId: string, scriptIds: readonly string[]): OrderQuote | null {
  const board = useBoard(sessionId);
  const jobs = useVideoJobs(sessionId);
  const workspace = useWorkspace();
  const [held, setHeld] = useState<{ asked: string; quote: OrderQuote } | null>(null);
  const asked = scriptIds.join(",");
  useEffect(() => {
    if (!board || !jobs || !workspace) return;
    if (!asked) {
      setHeld(null);
      return;
    }
    let current = true;
    api
      .invoke("video:order-price", { sessionId, scriptIds: asked.split(",") })
      .then((next) => {
        if (current) setHeld({ asked, quote: next });
      })
      .catch(() => {
        if (current) setHeld(null);
      });
    return () => {
      current = false;
    };
  }, [sessionId, asked, board, jobs, workspace]);
  return held?.asked === asked ? held.quote : null;
}
