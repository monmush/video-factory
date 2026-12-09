import type { Series } from "./ipc";
import { effectiveMention } from "./series-guide";

export interface ProductShare {
  productId: string;
  share: number;
}

export type ProductMix = ProductShare[];

export function mixProblem(mix: ProductMix, isProduct: (id: string) => boolean): string | null {
  const ids = new Set<string>();
  for (const entry of mix) {
    if (!isProduct(entry.productId)) return "Không tìm thấy sản phẩm";
    if (ids.has(entry.productId)) return "Sản phẩm bị lặp";
    ids.add(entry.productId);
    if (!Number.isInteger(entry.share) || entry.share < 1 || entry.share > 100) {
      return "Tỉ lệ phải là số nguyên từ 1 đến 100";
    }
  }
  const total = mixTotal(mix);
  if (mix.length && total !== 100) return `Tổng là ${total}%, cần 100%`;
  return null;
}

const mixTotal = (mix: ProductMix) => mix.reduce((n, e) => n + e.share, 0);

export function evenMix(productIds: readonly string[]): ProductMix {
  const n = productIds.length;
  if (!n) return [];
  const base = Math.floor(100 / n);
  return productIds.map((productId, i) => ({
    productId,
    share: base + (i < 100 - base * n ? 1 : 0),
  }));
}

export function assignProducts(
  mix: ProductMix | undefined,
  existing: readonly (string | null)[],
  count: number,
): (string | undefined)[] {
  if (!mix?.length) return Array.from({ length: count }, () => undefined);
  const counts = new Map(mix.map((e) => [e.productId, 0]));
  for (const id of existing) {
    if (id && counts.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let total = existing.length;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    total++;
    let best = mix[0] as ProductShare;
    let bestGap = Number.NEGATIVE_INFINITY;
    for (const entry of mix) {
      const gap = (entry.share / 100) * total - (counts.get(entry.productId) ?? 0);
      if (gap > bestGap + 1e-9) {
        best = entry;
        bestGap = gap;
      }
    }
    counts.set(best.productId, (counts.get(best.productId) ?? 0) + 1);
    out.push(best.productId);
  }
  return out;
}

export function defaultMix(productIds: readonly string[], offset: number): ProductMix {
  const n = productIds.length;
  if (!n) return [];
  const start = ((Math.trunc(offset) % n) + n) % n;
  return evenMix([...productIds.slice(start), ...productIds.slice(0, start)]);
}

export function mentionedProducts(
  text: string,
  products: readonly { id: string; handle: string }[],
): string[] {
  const found: { id: string; at: number }[] = [];
  const lower = text.toLowerCase();
  for (const p of products) {
    const tag = `@${p.handle.toLowerCase()}`;
    if (tag.length < 2) continue;
    for (let at = lower.indexOf(tag); at >= 0; at = lower.indexOf(tag, at + 1)) {
      const before = at > 0 ? (lower[at - 1] as string) : "";
      const after = lower[at + tag.length] ?? "";
      if (!/[a-z0-9-]/.test(before) && !/[a-z0-9-]/.test(after)) {
        found.push({ id: p.id, at });
        break;
      }
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.id))];
}

export function newTopicProducts(input: {
  named: readonly (string | null | undefined)[];
  onBoard: readonly (string | null)[];
  mentioned?: readonly string[];
  choice?: ProductChoice;
  savedMix?: ProductMix;
  seriesProductIds: readonly string[];
  offset: number;
  withoutProducts?: boolean;
}): (string | null | undefined)[] {
  const { named, onBoard, mentioned, choice, savedMix, seriesProductIds, offset } = input;
  const given = named.filter((p): p is string | null => p !== undefined);
  const open = named.filter((p) => p === undefined).length;
  const every = (product: string | null) => Array.from({ length: open }, () => product);
  const assigned: (string | null | undefined)[] = mentioned?.length
    ? assignProducts(evenMix(mentioned), [], open)
    : choice === "none"
      ? every(null)
      : choice
        ? every(choice.productId)
        : input.withoutProducts
          ? every(null)
          : assignProducts(
              savedMix?.length ? savedMix : defaultMix(seriesProductIds, offset),
              [...onBoard, ...given],
              open,
            );
  let next = 0;
  return named.map((p) => (p !== undefined ? p : assigned[next++]));
}

export type ProductChoice = { productId: string } | "none";

export function liveProductChoice(
  series: Pick<Series, "productChoice" | "productIds">,
): ProductChoice | undefined {
  const choice = series.productChoice;
  if (choice === "none") return "none";
  return choice && series.productIds.includes(choice.productId) ? choice : undefined;
}

export type NewScriptProduct = { productId: string } | "share" | "none";

export function newScriptProduct(
  series: Pick<Series, "productChoice" | "productIds" | "guide">,
): NewScriptProduct {
  const choice = liveProductChoice(series);
  if (choice) return choice;
  const [only, ...more] = series.productIds;
  if (!only || effectiveMention(series.guide, series.productIds.length) === "none") return "none";
  return more.length ? "share" : { productId: only };
}

interface NamedProduct {
  id: string;
  name: string;
  handle: string;
}

const productLabel = (p: NamedProduct) => `${p.name} (@${p.handle})`;

export function newScriptProductText(
  series: Pick<Series, "productChoice" | "productIds" | "guide">,
  products: readonly NamedProduct[],
): string {
  const next = newScriptProduct(series);
  if (next === "share") return "chia đều các sản phẩm của series";
  const product = next === "none" ? undefined : products.find((p) => p.id === next.productId);
  return product ? productLabel(product) : "không có sản phẩm";
}

export function missingProductProblem(
  series: Pick<Series, "productChoice" | "productIds" | "guide">,
  products: readonly NamedProduct[],
): string | null {
  if (
    !series.productIds.length ||
    effectiveMention(series.guide, series.productIds.length) === "none" ||
    liveProductChoice(series) === "none"
  ) {
    return null;
  }
  const own = series.productIds.flatMap((id) => products.find((p) => p.id === id) ?? []);
  return `Series có sản phẩm nên cần product. Sản phẩm của series: ${own.map(productLabel).join(", ")}. Sản phẩm cho kịch bản mới: ${newScriptProductText(series, products)}. Viết kịch bản quanh một sản phẩm trong đó rồi gửi lại với product; chỉ gửi product: "không" khi người dùng muốn video không có sản phẩm.`;
}
