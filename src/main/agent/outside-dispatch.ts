import { z } from "zod";
import type { AgentToolEvent, AgentToolOutcome } from "../../shared/activity";
import { formatCost } from "../../shared/credits";
import { neverThrow } from "../never-throw";
import {
  offeredOutside,
  outsideError,
  outsideRefusal,
  outsideText,
  type ToolTerms,
} from "./outside-policy";
import { asOutsideWork, asQuotedWork, PaidFromOutside, type QuotedRecord } from "./outside-work";
import { type Priced, QUOTE_LIFETIME_MS, type QuoteBook, type Redeemed } from "./quotes";
import type { SpendLimit } from "./spend-limit";
import { cutText, storedArgs } from "./stored-args";

export type OutsideAnswer =
  | { kind: "text"; text: string; unspentUsd?: number }
  | { kind: "image"; text: string; data: string; mimeType: "image/jpeg" };

export interface SpendGuard {
  quotes: QuoteBook;
  limit: SpendLimit;
}

export type NoteToolCall = (event: AgentToolEvent) => void;

interface Trace {
  outcome?: AgentToolOutcome;
  usd?: number;
}

export interface OutsideEntry extends ToolTerms {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly?: true;
  destructive?: true;
  price?(args: Record<string, unknown>): Promise<Priced>;
  call(args: Record<string, unknown>, quoted?: Priced): Promise<OutsideAnswer>;
}

export type OutsideContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export type OutsideResult = {
  content: OutsideContent[];
  isError?: true;
};

export const NO_SUCH_TOOL = "Không có công cụ này. Xem lại danh sách công cụ.";

export const offered = (entries: readonly OutsideEntry[]) =>
  entries.filter((e) => offeredOutside(e) && (e.cost !== "spends" || e.price !== undefined));

const QUOTE_ARG = {
  quote: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Bỏ trống ở lần gọi đầu: chỉ báo giá, chưa làm gì. Sau khi người dùng đồng ý giá, gọi lại với đúng tham số đó và mã quote nhận được",
    ),
};

const shapeOf = (entry: OutsideEntry): z.ZodRawShape =>
  entry.cost === "spends" ? { ...entry.shape, ...QUOTE_ARG } : entry.shape;

const annotations = (entry: OutsideEntry) => ({
  readOnlyHint: entry.readOnly === true,
  destructiveHint: entry.readOnly !== true && entry.destructive === true,
  openWorldHint: false,
});

export function listed(entries: readonly OutsideEntry[]) {
  return offered(entries).map((entry) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(z.object(shapeOf(entry))) as Record<
      string,
      unknown
    >;
    return {
      name: entry.name,
      description: entry.description,
      inputSchema: { ...inputSchema, type: "object" as const },
      annotations: annotations(entry),
    };
  });
}

const failed = (text: string): OutsideResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

function fieldProblem(issue: z.core.$ZodIssue): string {
  const field = issue.path.map(String).join(".");
  if (issue.code === "too_big" && issue.origin === "string") {
    return `${field} dài quá ${issue.maximum} ký tự`;
  }
  return field;
}

function invalidArguments(error: z.ZodError): string {
  const fields = [...new Set(error.issues.map(fieldProblem).filter(Boolean))];
  return fields.length
    ? `Tham số chưa đúng: ${fields.join(", ")}. Xem lại mô tả của công cụ.`
    : "Tham số chưa đúng. Xem lại mô tả của công cụ.";
}

function shown(answer: OutsideAnswer, roots: readonly string[]): OutsideResult {
  const text: OutsideContent = { type: "text", text: outsideText(answer.text, roots) };
  return answer.kind === "text"
    ? { content: [text] }
    : { content: [text, { type: "image", data: answer.data, mimeType: answer.mimeType }] };
}

const minutes = Math.round(QUOTE_LIFETIME_MS / 60000);

const priceLine = (usd: number) => (usd > 0 ? `Giá khoảng ${formatCost(usd)}.` : "Không tốn tiền.");

function quoteAnswer(
  entry: OutsideEntry,
  args: Record<string, unknown>,
  priced: Priced,
  guard: SpendGuard,
): OutsideAnswer {
  const refused = guard.limit.refusal(priced.usd);
  if (refused) {
    return { kind: "text", text: `${priced.what}\n${priceLine(priced.usd)}\n\n${refused}` };
  }
  const { limit, left } = guard.limit.state();
  const token = guard.quotes.issue(entry.name, args, priced);
  return {
    kind: "text",
    text: [
      priced.what,
      priceLine(priced.usd),
      `Giới hạn mỗi ngày cho việc AI ngoài bắt đầu: còn ${formatCost(left)} trong ${formatCost(limit)}.`,
      `Chưa làm gì. Báo người dùng việc trên và giá; chỉ khi họ đồng ý mới gọi lại ${entry.name} với đúng tham số này và quote "${token}" (dùng được ${minutes} phút, một lần).`,
    ].join("\n"),
  };
}

const ASK_AGAIN = "Chưa làm gì. Gọi lại không có quote để lấy giá mới rồi hỏi người dùng.";

const QUOTE_REFUSAL: Record<Exclude<Redeemed, { ok: true }>["reason"], string> = {
  unknown: `Mã báo giá không đúng. ${ASK_AGAIN}`,
  expired: `Mã báo giá đã hết hạn. ${ASK_AGAIN}`,
  used: "Mã báo giá này đã dùng rồi, việc đó đã bắt đầu. Muốn làm thêm thì gọi lại không có quote để lấy giá mới và hỏi người dùng.",
  "other-request":
    "Mã báo giá này cho một yêu cầu khác. Gọi lại với đúng tham số đã báo giá, hoặc lấy giá mới.",
  changed: "",
};

function quoteRefusal(redeemed: Exclude<Redeemed, { ok: true }>): string {
  if (redeemed.reason !== "changed") return QUOTE_REFUSAL[redeemed.reason];
  return `Tình trạng đã đổi từ lúc báo giá; giá bây giờ khoảng ${formatCost(redeemed.usd)}. Chưa làm gì. Hỏi lại người dùng, rồi gọi lại không có quote để lấy mã mới.`;
}

async function spend(
  entry: OutsideEntry & Required<Pick<OutsideEntry, "price">>,
  { quote, ...args }: Record<string, unknown>,
  guard: SpendGuard,
  trace: Trace,
): Promise<OutsideAnswer | string> {
  const priced = await asOutsideWork(() => entry.price(args));
  trace.usd = priced.usd;
  if (typeof quote !== "string") {
    trace.outcome = "quoted";
    return quoteAnswer(entry, args, priced, guard);
  }
  const redeemed = guard.quotes.redeem(quote, entry.name, args, priced);
  if (!redeemed.ok) return quoteRefusal(redeemed);
  const reserved = await guard.limit.reserve(priced.usd);
  if (typeof reserved === "string") return reserved;
  console.log(`[agent] ${entry.name} started from outside, estimated ${formatCost(priced.usd)}`);
  const record: QuotedRecord = { submitted: false, reserved };
  const giveBack = (usd: number) =>
    guard.limit
      .release(reserved, usd)
      .catch((error) => console.error("[agent] could not give back unspent agent money", error));
  let answer: OutsideAnswer;
  try {
    answer = await asQuotedWork(record, () => entry.call(args, priced));
  } catch (error) {
    if (!record.submitted) await giveBack(reserved.usd);
    throw error;
  }
  if (answer.kind === "text" && answer.unspentUsd) await giveBack(answer.unspentUsd);
  return answer;
}

const hasPrice = (
  entry: OutsideEntry,
): entry is OutsideEntry & Required<Pick<OutsideEntry, "price">> => entry.price !== undefined;

async function run(
  entry: OutsideEntry,
  args: Record<string, unknown>,
  guard: SpendGuard,
  trace: Trace,
) {
  if (entry.cost !== "spends") return asOutsideWork(() => entry.call(args));
  if (!hasPrice(entry)) return NO_SUCH_TOOL;
  return spend(entry, args, guard, trace);
}

interface OutsideRequest {
  name: string;
  args: unknown;
  ownTextAi: boolean;
  roots: readonly string[];
}

interface Settled {
  result: OutsideResult;
  outcome: AgentToolOutcome;
  error?: string;
}

const refusedWith = (text: string): Settled => ({
  result: failed(text),
  outcome: "refused",
  error: text,
});

async function settle(
  entries: readonly OutsideEntry[],
  request: OutsideRequest,
  guard: SpendGuard,
  trace: Trace,
): Promise<Settled> {
  const entry = offered(entries).find((e) => e.name === request.name);
  if (!entry) return { result: failed(NO_SUCH_TOOL), outcome: "no-such-tool" };
  const refused = outsideRefusal(entry, request.ownTextAi);
  if (refused) return refusedWith(refused);
  const parsed = z.object(shapeOf(entry)).safeParse(request.args ?? {});
  if (!parsed.success) return refusedWith(invalidArguments(parsed.error));
  try {
    const answer = await run(entry, parsed.data, guard, trace);
    if (typeof answer === "string") return refusedWith(answer);
    return { result: shown(answer, request.roots), outcome: trace.outcome ?? "done" };
  } catch (error) {
    if (error instanceof PaidFromOutside) {
      console.error(`[agent] ${entry.name} tried to spend money from outside`);
    } else {
      console.warn(`[agent] ${entry.name} failed:`, error);
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      result: failed(outsideError(message, request.roots)),
      outcome: "failed",
      error: message,
    };
  }
}

const sessionOf = (args: unknown) => {
  const session = (args as { session?: unknown } | null)?.session;
  return typeof session === "string" && session ? { sessionId: session } : {};
};

export async function callOutside(
  entries: readonly OutsideEntry[],
  request: OutsideRequest,
  guard: SpendGuard,
  note?: NoteToolCall,
): Promise<OutsideResult> {
  const began = Date.now();
  const trace: Trace = {};
  const settled = await settle(entries, request, guard, trace);
  if (note) {
    neverThrow(() =>
      note({
        name: "agent-tool",
        tool: request.name,
        args: storedArgs(request.args),
        outcome: settled.outcome,
        ms: Date.now() - began,
        ...sessionOf(request.args),
        ...(trace.usd !== undefined && settled.outcome !== "refused" ? { usd: trace.usd } : {}),
        ...(settled.error ? { error: cutText(settled.error) } : {}),
      }),
    );
  }
  return settled.result;
}
