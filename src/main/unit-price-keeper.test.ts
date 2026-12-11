import { describe, expect, it } from "vitest";
import { FETCHED_PRICE_KEPT_MS, unitPriceKeeper } from "./unit-price-keeper";

const ENDPOINT = "google/gemini-omni-flash/v1.2/image-to-video";
const LISTED = 0.0819;

function keeperAnswering(answers: (number | null)[]) {
  let now = 0;
  let asked = 0;
  const price = unitPriceKeeper(
    async () => answers[asked++] ?? null,
    () => LISTED,
    () => now,
  );
  return {
    price,
    later: (ms: number) => {
      now += ms;
    },
    asked: () => asked,
  };
}

describe("the unit price used for a billed charge", () => {
  it("is fetched again once the hour is up, so a changed price is not missed", async () => {
    const k = keeperAnswering([0.0273, 0.05]);
    expect(await k.price(ENDPOINT)).toBe(0.0273);
    k.later(FETCHED_PRICE_KEPT_MS - 1);
    expect(await k.price(ENDPOINT)).toBe(0.0273);
    expect(k.asked()).toBe(1);
    k.later(1);
    expect(await k.price(ENDPOINT)).toBe(0.05);
    expect(k.asked()).toBe(2);
  });

  it("stays the last fetched price, not the listed one, when a refresh fails", async () => {
    const k = keeperAnswering([0.0273, null]);
    expect(await k.price(ENDPOINT)).toBe(0.0273);
    k.later(FETCHED_PRICE_KEPT_MS);
    expect(await k.price(ENDPOINT)).toBe(0.0273);
  });

  it("is the listed price when no price was ever fetched", async () => {
    const k = keeperAnswering([null]);
    expect(await k.price(ENDPOINT)).toBe(LISTED);
  });
});
