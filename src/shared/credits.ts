export function formatCost(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function formatSmallCost(usd: number): string {
  if (usd === 0 || usd >= 1) return formatCost(usd);
  return `$${usd.toFixed(4).replace(/0{1,2}$/, "")}`;
}
