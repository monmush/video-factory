export interface PoolPlace {
  id: string;
  name: string;
}

export type PlaceChoice =
  | { kind: "listed"; id: string }
  | { kind: "new"; name: string; description: string };

export const NEW_PLACE_NAME_MAX = 60;
export const NEW_PLACE_DESCRIPTION_MAX = 800;

const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");

const listedNamed = (pool: readonly PoolPlace[], name: string) =>
  pool.find((p) => nameKey(p.name) === nameKey(name));

const textOf = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max).trim() : "";

const fieldOf = (answer: unknown, key: string): unknown =>
  answer && typeof answer === "object" ? (answer as Record<string, unknown>)[key] : undefined;

export function readPlaceChoice(
  answer: unknown,
  pool: readonly PoolPlace[],
  referenceId: string,
): PlaceChoice {
  const reference: PlaceChoice = { kind: "listed", id: referenceId };
  const asked = fieldOf(answer, "place");
  if (typeof asked === "string") {
    const listed = listedNamed(pool, asked);
    return listed ? { kind: "listed", id: listed.id } : reference;
  }
  const invented = fieldOf(answer, "new");
  const name = textOf(fieldOf(invented, "name"), NEW_PLACE_NAME_MAX);
  const description = textOf(fieldOf(invented, "description"), NEW_PLACE_DESCRIPTION_MAX);
  if (!name || !description) return reference;
  const listed = listedNamed(pool, name);
  return listed ? { kind: "listed", id: listed.id } : { kind: "new", name, description };
}
