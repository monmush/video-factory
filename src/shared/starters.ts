import type { Asset, AssetImage, AssetKind } from "./ipc";

export const STARTER_LINH = "d4f76165-02f7-4342-b937-3ff9e2dfea1e";
export const STARTER_KHOA = "417a8667-a343-4c44-9d61-f702a1d76409";
export const STARTER_CO_HANH = "ede4e015-e714-4094-bb3e-5188c378aa71";

export const STARTER_QUAN_CA_PHE = "0a42af1d-3897-460e-b570-39075876b59a";
export const STARTER_PHONG_KHACH = "eded1d75-b3a1-4267-a85d-b942bda6e6e1";
export const STARTER_BAN_BEP = "0f44b261-067f-4e56-9698-488a0c690563";
export const STARTER_STUDIO_MAU = "803d988f-fd12-4163-8c0b-fa2f424732fe";

export type StarterKind = Extract<AssetKind, "character" | "environment">;

export const STARTER_IDS: Record<StarterKind, readonly string[]> = {
  character: [STARTER_LINH, STARTER_KHOA, STARTER_CO_HANH],
  environment: [STARTER_QUAN_CA_PHE, STARTER_PHONG_KHACH, STARTER_BAN_BEP, STARTER_STUDIO_MAU],
};

export const isStarterKind = (value: unknown): value is StarterKind =>
  value === "character" || value === "environment";

const STARTER_KINDS: readonly StarterKind[] = ["character", "environment"];

export function startersToAdd(input: {
  force: boolean;
  kind?: StarterKind;
  assets: readonly Pick<Asset, "kind">[];
  addedBefore: Record<StarterKind, boolean>;
}): StarterKind[] {
  const asked = input.kind ? [input.kind] : STARTER_KINDS;
  const emptyOf = (kind: StarterKind) => !input.assets.some((a) => a.kind === kind);
  return asked.filter((kind) => input.force || (emptyOf(kind) && !input.addedBefore[kind]));
}

const withoutCost = <T extends { costUsd?: number | null; costBilled?: boolean }>(item: T): T => {
  const { costUsd: _, costBilled: __, ...rest } = item;
  return rest as T;
};

const freeImage = (image: AssetImage): AssetImage => ({
  ...image,
  ...(image.made ? { made: withoutCost(image.made) } : {}),
  ...(image.original?.made
    ? { original: { ...image.original, made: withoutCost(image.original.made) } }
    : {}),
});

export const freeStarter = (asset: Asset): Asset => ({
  ...asset,
  images: asset.images.map(freeImage),
  ...(asset.voiceTakes ? { voiceTakes: asset.voiceTakes.map(withoutCost) } : {}),
});

export const presentStarterIds = (
  assets: readonly Pick<Asset, "id" | "kind">[],
  kind: StarterKind,
): string[] =>
  STARTER_IDS[kind].filter((id) => assets.some((asset) => asset.id === id && asset.kind === kind));

export const allStartersPresent = (
  assets: readonly Pick<Asset, "id" | "kind">[],
  kind: StarterKind,
): boolean => presentStarterIds(assets, kind).length === STARTER_IDS[kind].length;
