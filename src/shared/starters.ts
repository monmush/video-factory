import type { Asset } from "./ipc";

export const STARTER_LINH = "d4f76165-02f7-4342-b937-3ff9e2dfea1e";
export const STARTER_KHOA = "417a8667-a343-4c44-9d61-f702a1d76409";
export const STARTER_CO_HANH = "ede4e015-e714-4094-bb3e-5188c378aa71";

export const STARTER_CHARACTER_IDS: readonly string[] = [
  STARTER_LINH,
  STARTER_KHOA,
  STARTER_CO_HANH,
];

export const startersAddThemselves = (characterCount: number, addedBefore: boolean): boolean =>
  characterCount === 0 && !addedBefore;

export const presentStarterIds = (assets: readonly Pick<Asset, "id" | "kind">[]): string[] =>
  STARTER_CHARACTER_IDS.filter((id) =>
    assets.some((asset) => asset.id === id && asset.kind === "character"),
  );

export const allStartersPresent = (assets: readonly Pick<Asset, "id" | "kind">[]): boolean =>
  presentStarterIds(assets).length === STARTER_CHARACTER_IDS.length;
