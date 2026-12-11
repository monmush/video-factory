import { describe, expect, it } from "vitest";
import {
  quiet,
  startedPeriod,
  withCharge,
  withExpired,
  withFailed,
  withNotSent,
  withSending,
  withSent,
} from "./paid-period";

const START = "2026-12-11T09:00:00.000Z";
const LATER = 10_000;

const twoSent = () =>
  withSent(withSent(withSending(withSending(startedPeriod(START))), "a", LATER), "b", LATER);

describe("a paid period", () => {
  it("stays open until every request sent in it has a result or failed", () => {
    const sent = twoSent();
    expect(quiet(withSending(startedPeriod(START)))).toBe(false);
    expect(quiet(sent)).toBe(false);
    const one = withCharge(sent, "a", 0.5);
    expect(quiet(one)).toBe(false);
    const both = withFailed(one, "b");
    expect(quiet(both)).toBe(true);
    expect(both.recordedUsd).toBe(0.5);
    expect(both.uncertain).toBe(false);
  });

  it("cannot be checked when a charge it did not send lands in it", () => {
    expect(withCharge(twoSent(), "older", 1).uncertain).toBe(true);
    expect(withCharge(twoSent(), "a", null).uncertain).toBe(true);
    expect(withFailed(twoSent(), "older")).toEqual(twoSent());
  });

  it("cannot be checked when a send may have reached the provider unseen", () => {
    const sending = withSending(startedPeriod(START));
    expect(withNotSent(sending, false)).toMatchObject({ sending: 0, uncertain: false });
    expect(withNotSent(sending, true)).toMatchObject({ sending: 0, uncertain: true });
  });

  it("lets go of a request past its deadline and is then not checked", () => {
    const stuck = withExpired(twoSent(), LATER + 1);
    expect(quiet(stuck)).toBe(true);
    expect(stuck.uncertain).toBe(true);
    expect(withExpired(twoSent(), LATER)).toEqual(twoSent());
  });
});
