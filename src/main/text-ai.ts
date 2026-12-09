import { askClaudeCode } from "./claude-code";
import { orderIdentity, orderPaid } from "./paid-order";
import { falClient, providerMode } from "./providers";
import { readSettings } from "./settings";
import { type TextAiMode, type TextAsk, textAsker } from "./text-route";
import { logUsage } from "./usage";

const FAL_ENDPOINT = "openrouter/router";
const FAL_MODEL = "google/gemini-2.5-flash";

export type { TextAiMode } from "./text-route";

export function textAiMode(): TextAiMode {
  if (readSettings().textProvider === "claude-code") return "claude-code";
  return providerMode() === "fixture" ? "fixture" : "fal";
}

export const textAiIsOwn = () => textAiMode() !== "fal";

const stopped = () => new Error("Đã dừng");

function limiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const turn = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const go = () => {
        signal?.removeEventListener("abort", leave);
        resolve();
      };
      const leave = () => {
        const at = waiting.indexOf(go);
        if (at >= 0) waiting.splice(at, 1);
        reject(stopped());
      };
      waiting.push(go);
      signal?.addEventListener("abort", leave, { once: true });
    });
  return async <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (signal?.aborted) throw stopped();
    if (active >= limit) await turn(signal);
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

const CLAUDE_CODE_PROCESSES_AT_ONCE = 5;
const CLAUDE_CODE_TIMEOUT_MS = 240_000;
const queues = { "claude-code": limiter(CLAUDE_CODE_PROCESSES_AT_ONCE), fal: limiter(6) };

const PICTURE_CHECKS_AT_ONCE = 4;
const pictureChecks = limiter(PICTURE_CHECKS_AT_ONCE);

export const askClaudeToLook = (input: Parameters<typeof askClaudeCode>[0]) =>
  pictureChecks(() => askClaudeCode(input));

function askOwnClaude(input: TextAsk): Promise<string> {
  return queues["claude-code"](async () => {
    const answer = await askClaudeCode({
      system: input.system,
      prompt: input.prompt,
      ...(input.model ? { model: input.model } : {}),
      ...(input.effort ? { effort: input.effort } : {}),
      ...(input.onText ? { onText: input.onText } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      timeoutMs: input.timeoutMs ?? CLAUDE_CODE_TIMEOUT_MS,
    });
    await logUsage({
      provider: "claude-code",
      purpose: input.purpose,
      sessionId: input.sessionId,
      notionalCostUsd: answer.notionalCostUsd,
      durationMs: answer.durationMs,
    });
    return answer.text;
  }, input.signal);
}

function askPaidText(input: TextAsk): Promise<string> {
  return queues.fal(async () => {
    const fal = await falClient();
    const body = {
      model: FAL_MODEL,
      prompt: input.prompt,
      system_prompt: input.system,
      temperature: input.temperature ?? 0.8,
    };
    const output = await orderPaid<{ output: string; usage?: { cost?: number } }, string>(
      fal,
      {
        identity: orderIdentity(FAL_ENDPOINT, JSON.stringify(body)),
        kind: "text",
        request: async () => ({ endpoint: FAL_ENDPOINT, input: body }),
        log: {
          purpose: input.purpose,
          model: FAL_MODEL,
          sessionId: input.sessionId,
          cost: (d) => d.usage?.cost ?? null,
        },
      },
      async ({ data }) => data.output,
    );
    if (input.signal?.aborted) throw stopped();
    return output;
  }, input.signal);
}

export const askText = textAsker({ mode: textAiMode, own: askOwnClaude, paid: askPaidText });

export function parseJsonObject<T>(text: string): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("AI trả về kết quả không đọc được");
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    throw new Error("AI trả về kết quả không đọc được");
  }
}
