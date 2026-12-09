import { describe, expect, it } from "vitest";
import { submitOutcome } from "./submit-attempt";

const answered = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const fetchFailed = (code: string) =>
  Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });

describe("submitOutcome", () => {
  it.each([400, 422, 429])("knows a refused submit (%i) was not sent", (status) => {
    expect(submitOutcome(answered(status))).toBe("not-sent");
  });

  it.each(["ENOTFOUND", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"])(
    "knows a connection that never opened (%s) sent nothing",
    (code) => {
      expect(submitOutcome(fetchFailed(code))).toBe("not-sent");
    },
  );

  it("cannot tell whether fal got a submit whose connection was reset", () => {
    expect(submitOutcome(fetchFailed("ECONNRESET"))).toBe("uncertain");
  });

  it("cannot tell whether fal got a submit that timed out", () => {
    expect(submitOutcome(new DOMException("timed out", "TimeoutError"))).toBe("uncertain");
  });

  it("cannot tell whether fal got a submit answered by a bad gateway", () => {
    expect(submitOutcome(answered(502))).toBe("uncertain");
  });

  it("treats an unknown failure as uncertain", () => {
    expect(submitOutcome(new Error("something odd"))).toBe("uncertain");
  });
});
