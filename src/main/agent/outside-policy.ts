export type ToolCost = "free" | "own-ai" | "spends";

export type ToolReach = "chat" | "chat-and-outside" | "outside";

export interface ToolTerms {
  cost: ToolCost;
  reach?: ToolReach;
}

export const NOT_OFFERED_OUTSIDE = "Việc này chỉ làm được trong M5 Studio.";

export const NEEDS_OWN_AI =
  "Việc này cần chọn Claude ở Cài đặt → AI viết văn bản trong M5 Studio. Báo người dùng điều đó.";

export const inChat = (terms: ToolTerms) => (terms.reach ?? "chat") !== "outside";

export const offeredOutside = (terms: ToolTerms) =>
  (terms.reach === "outside" || terms.reach === "chat-and-outside") && terms.cost !== "spends";

export function outsideRefusal(terms: ToolTerms, ownTextAi: boolean): string | null {
  if (!offeredOutside(terms)) return NOT_OFFERED_OUTSIDE;
  if (terms.cost === "own-ai" && !ownTextAi) return NEEDS_OWN_AI;
  return null;
}

const SOMETHING_WENT_WRONG = "Chưa làm được việc này. Thử lại sau, hoặc làm trong M5 Studio.";

const ABSOLUTE_PATH =
  /(?:[A-Za-z]:\\|\/(?:Users|home|private|var|tmp|Volumes|Library|opt)\/)[^\s"'`)\]]*/g;
const PROVIDER = /\b(?:fal(?:\.ai|\.media|\.run)?|eleven\s?labs|openrouter)\b/gi;
const KEY_LIKE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{16,}\b/gi;
const SECRET_LIKE = /\b(?:sk|key|token)[-_][A-Za-z0-9_-]{16,}\b/gi;
const STACK_LINE = /^\s*at .+$/m;

export function outsideText(text: string): string {
  return text
    .replace(KEY_LIKE, "…")
    .replace(SECRET_LIKE, "…")
    .replace(ABSOLUTE_PATH, "…")
    .replace(PROVIDER, "dịch vụ");
}

const looksInternal = (message: string) =>
  /^\s*[[{]/.test(message) ||
  STACK_LINE.test(message) ||
  /\b(?:ENOENT|EACCES|EPERM|ECONNREFUSED|ETIMEDOUT|TypeError|ReferenceError|SyntaxError|undefined|null)\b/.test(
    message,
  ) ||
  new RegExp(ABSOLUTE_PATH.source).test(message) ||
  new RegExp(PROVIDER.source, "i").test(message) ||
  new RegExp(KEY_LIKE.source, "i").test(message) ||
  new RegExp(SECRET_LIKE.source, "i").test(message);

export function outsideError(message: string): string {
  const firstLine = message.split("\n")[0]?.trim() ?? "";
  if (!firstLine || looksInternal(message)) return SOMETHING_WENT_WRONG;
  return firstLine;
}
