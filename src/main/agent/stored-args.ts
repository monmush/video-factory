const LONGEST_TEXT = 500;
const MOST_ITEMS = 20;
const BASE64 = /^(data:[^,]*;base64,)?[A-Za-z0-9+/_-]+={0,2}$/;

export const cutText = (text: string) =>
  text.length > LONGEST_TEXT ? `${text.slice(0, LONGEST_TEXT - 1)}…` : text;

const looksLikeData = (text: string) => text.length > LONGEST_TEXT && BASE64.test(text);

function stored(value: unknown): unknown {
  if (typeof value === "string") {
    return looksLikeData(value) ? `<data ${value.length} chars>` : cutText(value);
  }
  if (value instanceof Uint8Array) return `<binary ${value.byteLength} bytes>`;
  if (value instanceof ArrayBuffer) return `<binary ${value.byteLength} bytes>`;
  if (Array.isArray(value)) return value.slice(0, MOST_ITEMS).map(stored);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, stored(inner)]));
  }
  return value;
}

export function storedArgs(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) return {};
  const { quote: _, ...kept } = args as Record<string, unknown>;
  return stored(kept) as Record<string, unknown>;
}
