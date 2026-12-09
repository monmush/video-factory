import { estimateText } from "@shared/cost/table";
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
  const [quote, setQuote] = useState<OrderQuote | null>(null);
  const asked = scriptIds.join(",");
  useEffect(() => {
    if (!board || !jobs || !workspace) return;
    if (!asked) {
      setQuote(null);
      return;
    }
    let current = true;
    api
      .invoke("video:order-price", { sessionId, scriptIds: asked.split(",") })
      .then((next) => {
        if (current) setQuote(next);
      })
      .catch(() => {
        if (current) setQuote(null);
      });
    return () => {
      current = false;
    };
  }, [sessionId, asked, board, jobs, workspace]);
  return quote;
}

export const orderPriceText = (quote: OrderQuote) =>
  quote.exact ? estimateText(quote.maxUsd) : `tối đa ${estimateText(quote.maxUsd)}`;
