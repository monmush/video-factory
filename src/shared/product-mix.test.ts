import { describe, expect, it } from "vitest";
import type { Series } from "./ipc";
import {
  assignProducts,
  defaultMix,
  evenMix,
  mentionedProducts,
  missingProductProblem,
  mixProblem,
  newScriptProduct,
  newTopicProducts,
} from "./product-mix";

const known = (id: string) => ["bach", "hong", "luc", "co"].includes(id);

describe("a batch's product mix", () => {
  it("saves only whole shares of known products summing to 100", () => {
    expect(mixProblem(evenMix(["bach", "hong"]), known)).toBeNull();
    expect(mixProblem([], known)).toBeNull();
    expect(mixProblem([{ productId: "bach", share: 60 }], known)).toBe("Tổng là 60%, cần 100%");
    expect(mixProblem([{ productId: "x", share: 100 }], known)).toBe("Không tìm thấy sản phẩm");
    expect(
      mixProblem(
        [
          { productId: "bach", share: 50 },
          { productId: "bach", share: 50 },
        ],
        known,
      ),
    ).toBe("Sản phẩm bị lặp");
    expect(mixProblem([{ productId: "bach", share: 99.5 }], known)).toMatch(/số nguyên/);
  });

  it("splits evenly with the remainder on the first", () => {
    expect(evenMix(["bach", "hong", "luc"]).map((e) => e.share)).toEqual([34, 33, 33]);
    expect(evenMix(["bach"]).map((e) => e.share)).toEqual([100]);
  });

  it("gives new scripts the product the board is furthest behind on", () => {
    const half = evenMix(["bach", "hong"]);
    expect(assignProducts(half, ["bach", "bach"], 2)).toEqual(["hong", "hong"]);
    expect(assignProducts(half, [], 4)).toEqual(["bach", "hong", "bach", "hong"]);
    const mostly = [
      { productId: "bach", share: 75 },
      { productId: "hong", share: 25 },
    ];
    expect(assignProducts(mostly, [], 4)).toEqual(["bach", "bach", "hong", "bach"]);
    expect(assignProducts(half, [null, "luc"], 2)).toEqual(["bach", "hong"]);
  });

  it("assigns nothing without a mix, so the writer chooses", () => {
    expect(assignProducts(undefined, ["bach"], 2)).toEqual([undefined, undefined]);
    expect(assignProducts([], [], 1)).toEqual([undefined]);
  });
});

describe("the default mix", () => {
  it("splits evenly over the series' products, rotated by the batch", () => {
    expect(defaultMix(["a", "b", "c"], 0).map((e) => e.productId)).toEqual(["a", "b", "c"]);
    expect(defaultMix(["a", "b", "c"], 1).map((e) => e.productId)).toEqual(["b", "c", "a"]);
    expect(defaultMix(["a", "b", "c"], 4).map((e) => e.productId)).toEqual(["b", "c", "a"]);
    expect(defaultMix(["a", "b"], 1).map((e) => e.share)).toEqual([50, 50]);
  });

  it("gives a single product every script and is empty without products", () => {
    expect(defaultMix(["a"], 3)).toEqual([{ productId: "a", share: 100 }]);
    expect(defaultMix([], 3)).toEqual([]);
  });
});

describe("products mentioned in a request", () => {
  const products = [
    { id: "hong", handle: "hong-tra" },
    { id: "shan", handle: "hong-tra-shan" },
    { id: "bach", handle: "bach-tra" },
  ];

  it("finds whole tags in order of first appearance, once each", () => {
    expect(mentionedProducts("3 video @bach-tra và @hong-tra, thêm @bach-tra", products)).toEqual([
      "bach",
      "hong",
    ]);
  });

  it("does not match a handle inside a longer one or a word", () => {
    expect(mentionedProducts("về @hong-tra-shan", products)).toEqual(["shan"]);
    expect(mentionedProducts("mail@hong-tra", products)).toEqual([]);
    expect(mentionedProducts("(@hong-tra)", products)).toEqual(["hong"]);
  });

  it("ignores case", () => {
    expect(mentionedProducts("@Hong-Tra", products)).toEqual(["hong"]);
  });
});

describe("products for new topics", () => {
  const base = { onBoard: [], seriesProductIds: ["a", "b", "c"], offset: 0 };

  it("keeps a product named for a topic", () => {
    expect(newTopicProducts({ ...base, named: ["c", null, undefined] })).toEqual(["c", null, "a"]);
  });

  it("shares a request's mentioned products evenly, counting only the request", () => {
    expect(
      newTopicProducts({
        ...base,
        onBoard: ["b", "b"],
        named: [undefined, undefined, undefined, undefined],
        mentioned: ["b", "c"],
        savedMix: [{ productId: "a", share: 100 }],
      }),
    ).toEqual(["b", "c", "b", "c"]);
  });

  it("follows a saved mix before the default rotation", () => {
    expect(
      newTopicProducts({
        ...base,
        named: [undefined, undefined],
        savedMix: [{ productId: "c", share: 100 }],
      }),
    ).toEqual(["c", "c"]);
  });

  it("rotates over the series' products, balanced against the board", () => {
    expect(
      newTopicProducts({ ...base, offset: 1, named: [undefined, undefined, undefined] }),
    ).toEqual(["b", "c", "a"]);
    expect(newTopicProducts({ ...base, onBoard: ["a", "b"], named: [undefined] })).toEqual(["c"]);
  });

  it("gives a series' only product to every open topic", () => {
    expect(
      newTopicProducts({ ...base, seriesProductIds: ["a"], named: [undefined, undefined] }),
    ).toEqual(["a", "a"]);
  });

  it("follows the series' chosen product before the split and the saved mix", () => {
    expect(
      newTopicProducts({
        ...base,
        choice: { productId: "b" },
        savedMix: [{ productId: "a", share: 100 }],
        named: [undefined, undefined, undefined],
      }),
    ).toEqual(["b", "b", "b"]);
  });

  it("gives no product when the series chose none", () => {
    expect(newTopicProducts({ ...base, choice: "none", named: [undefined, undefined] })).toEqual([
      null,
      null,
    ]);
  });

  it("lets the request's mentions and a topic's named product beat the series' choice", () => {
    const chosen = { ...base, choice: { productId: "a" } };
    expect(newTopicProducts({ ...chosen, named: [undefined], mentioned: ["c"] })).toEqual(["c"]);
    expect(
      newTopicProducts({ ...chosen, choice: "none", named: [undefined], mentioned: ["c"] }),
    ).toEqual(["c"]);
    expect(
      newTopicProducts({ ...chosen, named: ["b", null, undefined], mentioned: ["c"] }),
    ).toEqual(["b", null, "c"]);
  });

  it("gives no product in a series that names none, unless the request or topic names one", () => {
    const none = { ...base, withoutProducts: true, savedMix: [{ productId: "a", share: 100 }] };
    expect(newTopicProducts({ ...none, named: [undefined, "b"] })).toEqual([null, "b"]);
    expect(newTopicProducts({ ...none, named: [undefined], mentioned: ["c"] })).toEqual(["c"]);
  });
});

describe("the product a series gives its next script", () => {
  const series = { productIds: ["a", "b"], guide: undefined };

  it("is the chosen product while it is still in the series", () => {
    expect(newScriptProduct({ ...series, productChoice: { productId: "b" } })).toEqual({
      productId: "b",
    });
    expect(newScriptProduct({ ...series, productChoice: { productId: "gone" } })).toBe("share");
  });

  it("is the only product, or none, without a choice", () => {
    expect(newScriptProduct({ ...series, productIds: ["a"] })).toEqual({ productId: "a" });
    expect(newScriptProduct({ ...series, productIds: [] })).toBe("none");
    expect(newScriptProduct({ ...series, productChoice: "none" })).toBe("none");
  });

  it("is none under the rule to leave products out, unless a product is chosen", () => {
    const quiet = { ...series, guide: { productMention: "none" } as Series["guide"] };
    expect(newScriptProduct(quiet)).toBe("none");
    expect(newScriptProduct({ ...quiet, productChoice: { productId: "a" } })).toEqual({
      productId: "a",
    });
  });
});

describe("a script the agent writes itself", () => {
  const products = [
    { id: "a", name: "Hồng trà", handle: "hong-tra" },
    { id: "b", name: "Bạch trà", handle: "bach-tra" },
  ];
  const series = { productIds: ["a", "b"], guide: undefined };

  it("needs a product in a series that has products, naming them and the choice", () => {
    const problem = missingProductProblem(
      { ...series, productChoice: { productId: "b" } },
      products,
    );
    expect(problem).toContain("Hồng trà (@hong-tra), Bạch trà (@bach-tra)");
    expect(problem).toContain("Sản phẩm cho kịch bản mới: Bạch trà (@bach-tra)");
  });

  it("needs none without products, under the rule to leave them out, or with the choice none", () => {
    expect(missingProductProblem({ ...series, productIds: [] }, products)).toBeNull();
    expect(missingProductProblem({ ...series, productChoice: "none" }, products)).toBeNull();
    expect(
      missingProductProblem(
        { ...series, guide: { productMention: "none" } as Series["guide"] },
        products,
      ),
    ).toBeNull();
  });
});
