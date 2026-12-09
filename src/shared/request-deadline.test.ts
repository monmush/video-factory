import { describe, expect, it } from "vitest";
import {
  CANCEL_GRACE_MS,
  CLIP_DEADLINE_MS,
  cancelAskedFor,
  downloadFailedMessage,
  gaveNoAnswerInTime,
  pastDeadline,
  requestOverdue,
  STILL_DEADLINE_MS,
} from "./request-deadline";

describe("requestOverdue", () => {
  const sent = "2026-11-19T10:00:00.000Z";
  const at = (ms: number) => Date.parse(sent) + ms;

  it("waits until the step's own deadline", () => {
    expect(requestOverdue("still", sent, at(STILL_DEADLINE_MS))).toBe(false);
    expect(requestOverdue("still", sent, at(STILL_DEADLINE_MS + 1))).toBe(true);
    expect(requestOverdue("clip", sent, at(STILL_DEADLINE_MS + 1))).toBe(false);
    expect(requestOverdue("clip", sent, at(CLIP_DEADLINE_MS + 1))).toBe(true);
  });

  it("never times out a request with no known send time", () => {
    expect(requestOverdue("clip", undefined, at(10 * CLIP_DEADLINE_MS))).toBe(false);
    expect(requestOverdue("clip", "not a date", at(10 * CLIP_DEADLINE_MS))).toBe(false);
  });
});

describe("gaveNoAnswerInTime", () => {
  const sent = "2026-11-19T10:00:00.000Z";
  const longAfter = Date.parse(sent) + 10 * CLIP_DEADLINE_MS;

  it("keeps an answer that arrived however long after the deadline", () => {
    expect(gaveNoAnswerInTime("clip", sent, longAfter, "done")).toBe(false);
    expect(gaveNoAnswerInTime("clip", sent, longAfter, "failed")).toBe(false);
  });

  it("gives up on a request still pending past its deadline", () => {
    expect(gaveNoAnswerInTime("clip", sent, longAfter, "pending")).toBe(true);
  });

  it("keeps waiting on a pending request inside its deadline", () => {
    const inTime = Date.parse(sent) + CLIP_DEADLINE_MS;
    expect(gaveNoAnswerInTime("clip", sent, inTime, "pending")).toBe(false);
  });
});

describe("downloadFailedMessage", () => {
  it("says a paid result's link has expired when the host no longer serves it", () => {
    for (const status of [403, 404, 410]) {
      expect(downloadFailedMessage(status)).toMatch(/hết hạn/);
    }
    expect(downloadFailedMessage(400)).not.toMatch(/hết hạn/);
    expect(downloadFailedMessage(undefined)).not.toMatch(/hết hạn/);
  });
});

describe("pastDeadline", () => {
  const sent = "2026-11-19T10:00:00.000Z";
  const deadline = Date.parse(sent) + STILL_DEADLINE_MS;
  const askedAt = new Date(deadline + 1000).toISOString();

  it("leaves a request alone before its deadline", () => {
    expect(pastDeadline("still", sent, undefined, deadline, "pending")).toBeNull();
  });

  it("asks to cancel a request still pending past its deadline", () => {
    expect(pastDeadline("still", sent, undefined, deadline + 1, "pending")).toBe("cancel");
  });

  it("keeps watching a request whose cancel was asked, within the grace", () => {
    const now = Date.parse(askedAt) + CANCEL_GRACE_MS - 1;
    expect(pastDeadline("still", sent, askedAt, now, "pending")).toBe("wait");
  });

  it("gives up once the grace after the cancel has passed", () => {
    const now = Date.parse(askedAt) + CANCEL_GRACE_MS;
    expect(pastDeadline("still", sent, askedAt, now, "pending")).toBe("give-up");
  });

  it("never cancels a request that has an answer", () => {
    expect(pastDeadline("still", sent, undefined, deadline + 1, "done")).toBeNull();
    expect(pastDeadline("still", sent, askedAt, deadline * 2, "failed")).toBeNull();
  });
});

describe("cancelAskedFor", () => {
  it("ignores a cancel asked for an earlier request of the step", () => {
    const cancelAsked = { requestId: "old", at: "2026-11-19T10:00:00.000Z" };
    expect(cancelAskedFor({ requestId: "new", cancelAsked })).toBeUndefined();
    expect(cancelAskedFor({ requestId: "old", cancelAsked })).toBe(cancelAsked);
  });
});
