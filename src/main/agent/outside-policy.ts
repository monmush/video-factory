export type ToolCost = "free" | "own-ai" | "spends";

export type ToolReach = "chat" | "chat-and-outside" | "outside";

export interface ToolTerms {
  cost: ToolCost;
  needsOwnAi?: true;
  reach?: ToolReach;
}

export const NOT_OFFERED_OUTSIDE = "Việc này chỉ làm được trong M5 Studio.";

export const NEEDS_OWN_AI =
  "Việc này cần chọn Claude ở Cài đặt → AI viết văn bản trong M5 Studio. Báo người dùng điều đó.";

export const inChat = (terms: ToolTerms) => (terms.reach ?? "chat") !== "outside";

export const offeredOutside = (terms: ToolTerms) =>
  terms.reach === "outside" || terms.reach === "chat-and-outside";

export function outsideRefusal(terms: ToolTerms, ownTextAi: boolean): string | null {
  if (!offeredOutside(terms)) return NOT_OFFERED_OUTSIDE;
  if ((terms.cost === "own-ai" || terms.needsOwnAi) && !ownTextAi) return NEEDS_OWN_AI;
  return null;
}

export const SOMETHING_WENT_WRONG =
  "Chưa làm được việc này. Thử lại sau, hoặc làm trong M5 Studio.";

const ABSOLUTE_PATH =
  /(?:[A-Za-z]:\\|(?:file:\/\/)?\/(?:Users|home|private|var|tmp|Volumes|Library|opt|Applications|System|usr|etc|mnt|srv|root|Network)\/)[^\n"'`)\]]*/g;
const PROVIDER = /\b(?:fal(?:\.ai|\.media|\.run)?|eleven\s?labs|openrouter)\b/gi;
const KEY_LIKE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{16,}\b/gi;
const SECRET_LIKE = /\b(?:sk|key|token)[-_][A-Za-z0-9_-]{16,}\b/gi;
const STACK_LINE = /^\s*at .+$/gm;
const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const INTERNAL =
  /\b(?:E[A-Z]{3,}|[A-Z][a-z]+Error|undefined|null|NaN|Invalid|Cannot|failed|status|stack)\b|[{}[\]<>]|=>|::|\.(?:ts|js|json|mjs)\b/;

const withoutRoots = (text: string, roots: readonly string[]) =>
  [...roots]
    .filter((root) => root.length > 1)
    .sort((a, b) => b.length - a.length)
    .reduce((t, root) => t.split(root).join("…"), text);

export function outsideText(text: string, roots: readonly string[] = []): string {
  return withoutRoots(text, roots)
    .replace(STACK_LINE, "")
    .replace(KEY_LIKE, "…")
    .replace(SECRET_LIKE, "…")
    .replace(ABSOLUTE_PATH, "…")
    .replace(PROVIDER, "dịch vụ")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

const sameAfterCleaning = (line: string, roots: readonly string[]) =>
  outsideText(line, roots) === line;

export function outsideError(message: string, roots: readonly string[] = []): string {
  const firstLine = message.split("\n")[0]?.trim() ?? "";
  const plain =
    firstLine.length > 0 &&
    VIETNAMESE.test(firstLine) &&
    !INTERNAL.test(firstLine) &&
    !new RegExp(STACK_LINE.source, "m").test(message) &&
    sameAfterCleaning(firstLine, roots);
  return plain ? firstLine : SOMETHING_WENT_WRONG;
}
