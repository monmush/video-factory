import { describe, expect, it } from "vitest";
import { pollTroubleVerdict } from "./poll-trouble";

const NOW = Date.parse("2026-12-10T17:10:00Z");
const MINUTE = 60_000;

const offline = () =>
  new TypeError("fetch failed", {
    cause: Object.assign(new Error("getaddrinfo ENOTFOUND queue.fal.run"), { code: "ENOTFOUND" }),
  });
const timedOut = () => Object.assign(new Error("read timed out"), { code: "ETIMEDOUT" });
const downstreamUnavailable = () =>
  Object.assign(
    new Error(
      '[{"loc":["body"],"msg":"Downstream service unavailable","type":"downstream_service_unavailable","url":"https://docs.fal.ai/errors#downstream_service_unavailable","input":{}}]',
    ),
    { status: 503 },
  );

const moment = (overdue: boolean, reachedMinutesAgo: number | null) => ({
  overdue,
  providerReachedAtMs: reachedMinutesAgo === null ? null : NOW - reachedMinutesAgo * MINUTE,
  nowMs: NOW,
});

describe("a poll that failed", () => {
  it("waits for the network without failing when nothing reaches the provider, however late", () => {
    expect(pollTroubleVerdict(offline(), moment(false, 30))).toBe("wait-offline");
    expect(pollTroubleVerdict(offline(), moment(true, 30))).toBe("wait-offline");
    expect(pollTroubleVerdict(offline(), moment(true, null))).toBe("wait-offline");
  });

  it("is this step's own trouble when the provider answered it, and ends at its deadline", () => {
    expect(pollTroubleVerdict(downstreamUnavailable(), moment(false, null))).toBe("poll-later");
    expect(pollTroubleVerdict(downstreamUnavailable(), moment(true, null))).toBe("deadline");
  });

  it("is this step's own trouble while other polls reach the provider, and ends at its deadline", () => {
    expect(pollTroubleVerdict(timedOut(), moment(false, 0.1))).toBe("poll-later");
    expect(pollTroubleVerdict(timedOut(), moment(true, 0.1))).toBe("deadline");
  });

  it("is a local failure when the error is not about reaching the provider", () => {
    expect(pollTroubleVerdict(new Error("Không nhận được ảnh"), moment(false, 0.1))).toBe(
      "local-failure",
    );
  });
});
