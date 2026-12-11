export const FETCHED_PRICE_KEPT_MS = 60 * 60_000;

interface FetchedPrice {
  usd: number;
  atMs: number;
}

export function unitPriceKeeper(
  fetchPrice: (endpoint: string) => Promise<number | null>,
  listedPrice: (endpoint: string) => number | null,
  nowMs: () => number,
): (endpoint: string) => Promise<number | null> {
  const fetched = new Map<string, FetchedPrice>();
  return async (endpoint) => {
    const kept = fetched.get(endpoint);
    if (kept && nowMs() - kept.atMs < FETCHED_PRICE_KEPT_MS) return kept.usd;
    const fresh = await fetchPrice(endpoint);
    if (fresh !== null) {
      fetched.set(endpoint, { usd: fresh, atMs: nowMs() });
      return fresh;
    }
    return kept?.usd ?? listedPrice(endpoint);
  };
}
