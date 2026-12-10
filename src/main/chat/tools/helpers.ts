import { readFile } from "node:fs/promises";
import { numberIn } from "../../../shared/board";
import type { Asset, Script } from "../../../shared/ipc";
import { scriptSeconds } from "../../../shared/pace";
import { seriesTargetSec } from "../../../shared/series-guide";
import { outsideError } from "../../agent/outside-policy";
import * as board from "../../board";
import { dataFile } from "../../paths";
import { scriptsByNumber } from "../../script-numbers";
import { getWorkspace } from "../../store";
import type { ToolHost } from "./define";

export const seconds = (s: Pick<Script, "lines" | "brief">, fallbackSec: number) =>
  Math.round(scriptSeconds(s, fallbackSec));

export const list = (numbers: number[]) => numbers.map((n) => `#${n}`).join(", ");

export async function pick(sessionId: string, numbers: number[]) {
  const ordered = await board.orderedScripts(sessionId);
  return { ordered, scripts: scriptsByNumber(ordered, numbers) };
}

export const numberOf = numberIn;

export const key = (s: string) => s.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();

export const named = (assets: Asset[], name: string) =>
  assets.find((a) => key(a.name) === key(name) || key(a.handle) === key(name));

export function productArg(assets: Asset[], value: string): Asset | null {
  if (/^(không|khong|none|-)?$/i.test(key(value))) return null;
  const product = named(
    assets.filter((a) => a.kind === "product"),
    value,
  );
  if (!product) {
    const names = assets.filter((a) => a.kind === "product").map((a) => `@${a.handle}`);
    throw new Error(
      `Không có sản phẩm "${value}". Thư viện có: ${names.join(", ") || "(chưa có)"}.`,
    );
  }
  return product;
}

export async function seriesOf(sessionId: string) {
  const { ws, session } = await board.findSession(sessionId);
  const series = ws.series.find((s) => s.id === session.seriesId);
  if (!series) throw new Error("Không tìm thấy series");
  return { ws, series };
}

export const fallbackSecOf = async (sessionId: string) =>
  seriesTargetSec((await seriesOf(sessionId)).series);

export function reasonFor(host: ToolHost, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return host.outside ? outsideError(message) : message;
}

export const stagingStarts = (host: ToolHost) =>
  host.outside ? "ngay bây giờ" : "ngay khi bạn trả lời xong";

const FEEDBACK_LINES = 8;

export async function recentFeedback(seriesId: string, skipLatest = false): Promise<string> {
  const text = await readFile(dataFile("feedback.jsonl"), "utf8").catch(() => "");
  if (!text) return "";
  const sessions = new Set(
    (await getWorkspace()).sessions.filter((s) => s.seriesId === seriesId).map((s) => s.id),
  );
  const rows = text
    .split("\n")
    .flatMap((line) => {
      try {
        const row = JSON.parse(line) as {
          at?: string;
          sessionId?: string;
          request?: string;
          summary?: string;
        };
        return row.sessionId && sessions.has(row.sessionId) ? [row] : [];
      } catch {
        return [];
      }
    })
    .slice(0, skipLatest ? -1 : undefined)
    .slice(-FEEDBACK_LINES);
  return rows
    .map((r) => `- ${(r.at ?? "").slice(0, 10)}: "${r.request ?? ""}" → ${r.summary ?? ""}`)
    .join("\n");
}
