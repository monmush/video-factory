import { describe, expect, it } from "vitest";
import {
  attemptRemovable,
  CLOCK_SLACK_MS,
  type ListedRequest,
  listedMatch,
  listingWindow,
  type SubmitAttempt,
  submitOutcome,
  UNCERTAIN_WAIT_MS,
  unreadableAttemptVerdict,
  verdictOf,
} from "./submit-attempt";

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

  it("cannot tell whether fal got a submit answered with a request timeout", () => {
    expect(submitOutcome(answered(408))).toBe("uncertain");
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

const AT = "2026-12-09T03:00:00.000Z";
const atMs = Date.parse(AT);
const minutes = (n: number) => n * 60_000;

const attempt: SubmitAttempt = {
  attempt: "a1",
  at: AT,
  kind: "still",
  endpoint: "openai/gpt-image-2/edit",
  input: { prompt: "a tea house", image_urls: ["https://x/1.png"], size: "9:16" },
  record: { purpose: "video-frame" },
};

const listed = (over: Partial<ListedRequest> = {}): ListedRequest => ({
  request_id: "r1",
  endpoint_id: attempt.endpoint,
  sent_at: "2026-12-09T03:00:00.400Z",
  ended_at: "2026-12-09T03:00:40.000Z",
  status_code: 200,
  json_input: { ...attempt.input },
  ...over,
});

describe("finding a lost submit in fal's list", () => {
  const none = new Set<string>();

  it("takes a listed request with the same input sent after the attempt", () => {
    expect(listedMatch(attempt, [listed()], none)?.request_id).toBe("r1");
  });

  it("allows keys fal adds to the input", () => {
    const input = { ...attempt.input, num_images: 1 };
    expect(listedMatch(attempt, [listed({ json_input: input })], none)).not.toBeNull();
  });

  it("never takes a request the app already knows", () => {
    expect(listedMatch(attempt, [listed()], new Set(["r1"]))).toBeNull();
  });

  it("never takes a request sent before the attempt", () => {
    const before = new Date(atMs - CLOCK_SLACK_MS - 1000).toISOString();
    expect(listedMatch(attempt, [listed({ sent_at: before })], none)).toBeNull();
  });

  it("never takes a request with another prompt", () => {
    const input = { ...attempt.input, prompt: "a market" };
    expect(listedMatch(attempt, [listed({ json_input: input })], none)).toBeNull();
  });

  it("never takes a request with other pictures", () => {
    const input = { ...attempt.input, image_urls: ["https://x/2.png"] };
    expect(listedMatch(attempt, [listed({ json_input: input })], none)).toBeNull();
  });

  it("takes the earliest of two copies", () => {
    const later = listed({ request_id: "r2", sent_at: "2026-12-09T03:00:05.000Z" });
    expect(listedMatch(attempt, [later, listed()], none)?.request_id).toBe("r1");
  });

  it("keeps a found request whatever its end, so the poll reads its failure", () => {
    expect(verdictOf(attempt, [listed({ status_code: 500 })], none, atMs, true)).toEqual({
      state: "accepted",
      requestId: "r1",
      sentAt: listed().sent_at,
    });
  });

  it("waits before sending again while the request may still be running", () => {
    expect(verdictOf(attempt, [], none, atMs + minutes(4), true)).toEqual({ state: "wait" });
  });

  it("sends again once the set time has passed with nothing listed", () => {
    expect(verdictOf(attempt, [], none, atMs + UNCERTAIN_WAIT_MS.still, true)).toEqual({
      state: "not-sent",
    });
  });

  it("waits longer for a clip than for a picture", () => {
    const clip = { ...attempt, kind: "clip" as const };
    expect(verdictOf(clip, [], none, atMs + minutes(10), true)).toEqual({ state: "wait" });
  });

  it("never takes a request sent long after the attempt", () => {
    const later = new Date(atMs + minutes(10)).toISOString();
    expect(listedMatch(attempt, [listed({ sent_at: later })], none)).toBeNull();
  });

  it("waits when the listing was cut short, however long it has been", () => {
    expect(verdictOf(attempt, [], none, atMs + minutes(60), false)).toEqual({ state: "wait" });
  });

  it("gives two attempts with the same input two different requests", () => {
    const second = { ...attempt, attempt: "a2", at: "2026-12-09T03:00:01.000Z" };
    const both = [listed(), listed({ request_id: "r2", sent_at: "2026-12-09T03:00:01.300Z" })];
    const first = verdictOf(attempt, both, none, atMs, true);
    const known = new Set(first.state === "accepted" ? [first.requestId] : []);
    const next = verdictOf(second, both, known, atMs, true);
    expect(first).toMatchObject({ state: "accepted", requestId: "r1" });
    expect(next).toMatchObject({ state: "accepted", requestId: "r2" });
  });

  it("leaves the second of two same attempts waiting when only one request is listed", () => {
    const second = { ...attempt, attempt: "a2", at: "2026-12-09T03:00:01.000Z" };
    expect(verdictOf(second, [listed()], new Set(["r1"]), atMs, true)).toEqual({ state: "wait" });
  });

  it("lists by end time far enough to hold a request that ran to its deadline", () => {
    const window = listingWindow(attempt);
    expect(Date.parse(window.start)).toBeLessThan(atMs);
    expect(Date.parse(window.end)).toBeGreaterThan(atMs + minutes(30));
  });
});

describe("an attempt file", () => {
  it("is never removed while a step or an order refers to it, however old", () => {
    expect(attemptRemovable(new Set(["a1"]), "a1", minutes(60 * 24 * 30))).toBe(false);
  });

  it("is removed a day after nothing refers to it", () => {
    expect(attemptRemovable(new Set(), "a1", minutes(60 * 23))).toBe(false);
    expect(attemptRemovable(new Set(), "a1", minutes(60 * 25))).toBe(true);
  });

  it("that cannot be read is waited on, then given up as not sent", () => {
    expect(unreadableAttemptVerdict(minutes(10))).toEqual({ state: "wait" });
    expect(unreadableAttemptVerdict(minutes(15))).toEqual({ state: "not-sent" });
  });
});
