import { describe, expect, it } from "vitest";
import { findOne } from "./lookup";

const words = {
  notFound: (ref: string) => `Không có "${ref}".`,
  several: (ref: string, list: string) => `"${ref}" trùng: ${list}.`,
  line: (r: { id: string; name: string }) => `${r.name} (id ${r.id})`,
};

const items = [
  { id: "a1", name: "sen", handle: "tra-sen" },
  { id: "b2", name: "Trà sen hộp", handle: "sen" },
  { id: "c3", name: "a1", handle: "khac" },
];

describe("finding the record an outside agent means", () => {
  it("takes an exact id before any name that happens to equal it", () => {
    expect(findOne(items, "a1", words).name).toBe("sen");
  });

  it("reads @handle as a handle only, never as another item's name", () => {
    expect(findOne(items, "@sen", words).id).toBe("b2");
  });

  it("refuses a plain word that names one item and is another item's handle, listing both", () => {
    expect(() => findOne(items, "sen", words)).toThrow(
      '"sen" trùng: sen (id a1); Trà sen hộp (id b2).',
    );
  });

  it("refuses a name two series share", () => {
    const series = [
      { id: "s1", name: "Tết" },
      { id: "s2", name: "tết " },
    ];
    expect(() => findOne(series, "Tết", words)).toThrow("Tết (id s1); tết  (id s2)");
    expect(findOne(series, "s2", words).id).toBe("s2");
  });
});
