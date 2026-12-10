import { describe, expect, it } from "vitest";
import { NEW_PLACE_NAME_MAX, readPlaceChoice } from "./place-choice";

const POOL = [
  { id: "shop", name: "Tiệm trà" },
  { id: "garden", name: "Vườn sau nhà" },
];

const read = (answer: unknown) => readPlaceChoice(answer, POOL, "shop");

describe("reading the place a script is staged in", () => {
  it("takes a listed place by its name, whatever its case and spacing", () => {
    expect(read({ place: "Vườn sau nhà" })).toEqual({ kind: "listed", id: "garden" });
    expect(read({ place: "  vườn   SAU nhà " })).toEqual({ kind: "listed", id: "garden" });
  });

  it("keeps the reference place for a name that is not listed or an answer it cannot read", () => {
    expect(read({ place: "Bãi biển" })).toEqual({ kind: "listed", id: "shop" });
    expect(read("garden")).toEqual({ kind: "listed", id: "shop" });
    expect(read(null)).toEqual({ kind: "listed", id: "shop" });
    expect(read({ new: { name: "Chợ đêm", description: "  " } })).toEqual({
      kind: "listed",
      id: "shop",
    });
  });

  it("invents a place only with a name and a description, trimmed to size", () => {
    const long = "Chợ đêm ".repeat(30);
    const choice = read({ new: { name: long, description: "  Dãy sạp tre dưới đèn vàng. " } });
    expect(choice.kind).toBe("new");
    if (choice.kind !== "new") return;
    expect(choice.name.length).toBeLessThanOrEqual(NEW_PLACE_NAME_MAX);
    expect(choice.description).toBe("Dãy sạp tre dưới đèn vàng.");
  });

  it("uses the listed place when the invented one has the same name", () => {
    expect(read({ new: { name: "tiệm TRÀ", description: "Một tiệm trà nhỏ." } })).toEqual({
      kind: "listed",
      id: "shop",
    });
  });
});
