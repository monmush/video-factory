import { type Asset, type AssetKind, SERIES_ASSET_FIELD, type Series } from "../../shared/ipc";

type ItemField = (typeof SERIES_ASSET_FIELD)[AssetKind];

export type ItemChange = Partial<Record<ItemField, string[]>>;

export function withItems(
  current: Pick<Series, "name" | ItemField>,
  add: readonly Pick<Asset, "id" | "kind" | "name">[],
  remove: readonly Pick<Asset, "id" | "kind" | "name">[],
): ItemChange {
  const change: ItemChange = {};
  for (const [kind, field] of Object.entries(SERIES_ASSET_FIELD) as [AssetKind, ItemField][]) {
    const adding = add.filter((a) => a.kind === kind);
    const removing = remove.filter((a) => a.kind === kind);
    if (!adding.length && !removing.length) continue;
    for (const asset of removing) {
      if (!current[field].includes(asset.id)) {
        throw new Error(`Series ${current.name} không có ${asset.name}.`);
      }
    }
    const kept = current[field].filter((id) => !removing.some((a) => a.id === id));
    change[field] = [...kept, ...adding.map((a) => a.id).filter((id) => !kept.includes(id))];
  }
  return change;
}
