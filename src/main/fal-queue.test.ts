import { describe, expect, it } from "vitest";
import {
  billableUnits,
  cancelOutcome,
  errorMessage,
  failedBrieflyInStatus,
  failureInStatus,
  mayStillBeBilled,
  outcomeOnceStarted,
  rejectsTheRequest,
  requestEndedIn,
  requestUrl,
  unitPriceFrom,
  withProviderReason,
} from "./fal-queue";

const headers = (units?: string) =>
  new Headers(units === undefined ? {} : { "X-Fal-Billable-Units": units });

describe("a queued request's result", () => {
  it("is read from the app's owner and alias, whatever path the endpoint adds", () => {
    expect(requestUrl("openai/gpt-image-2.6/sunburst/edit", "abc")).toBe(
      "https://queue.fal.run/openai/gpt-image-2.6/requests/abc",
    );
    expect(requestUrl("alibaba/wan-3.0-prime/image-to-video", "r1")).toBe(
      "https://queue.fal.run/alibaba/wan-3.0-prime/requests/r1",
    );
    expect(requestUrl("workflows/me/flow/run", "r2")).toBe(
      "https://queue.fal.run/workflows/me/flow/requests/r2",
    );
  });

  it("reports billed units only when the header holds a number", () => {
    expect(billableUnits(headers("16.8"))).toBe(16.8);
    expect(billableUnits(headers("0.0647"))).toBe(0.0647);
    expect(billableUnits(headers())).toBeNull();
    expect(billableUnits(headers("n/a"))).toBeNull();
  });

  it("is a rejection on a 4xx other than 429; a busy or failing server is tried again", () => {
    expect(rejectsTheRequest(422)).toBe(true);
    expect(rejectsTheRequest(404)).toBe(true);
    expect(rejectsTheRequest(429)).toBe(false);
    expect(rejectsTheRequest(503)).toBe(false);
  });

  it("is read again after a bare gateway error: the request may still finish and bill", () => {
    expect(requestEndedIn(503, null)).toBeNull();
    expect(requestEndedIn(502, { detail: "Bad Gateway" })).toBeNull();
    expect(requestEndedIn(500, { message: "Internal Server Error" })).toBeNull();
    expect(requestEndedIn(429, { detail: [] })).toBeNull();
  });

  it("is read again after a timeout or too-early answer, but over when the request is gone or refused", () => {
    expect(requestEndedIn(408, null)).toBeNull();
    expect(requestEndedIn(425, null)).toBeNull();
    expect(requestEndedIn(404, null)).toEqual({ busy: false });
    expect(requestEndedIn(422, null)).toEqual({ busy: false });
  });

  it("is over when the answer is the request's own error, even with a busy status", () => {
    const downstreamUnavailable = {
      detail: [
        {
          loc: ["body"],
          msg: "Downstream service unavailable",
          type: "downstream_service_unavailable",
          url: "https://docs.fal.ai/errors#downstream_service_unavailable",
          input: { prompt: "x" },
        },
      ],
    };
    expect(requestEndedIn(503, downstreamUnavailable)).toEqual({ busy: true });
    expect(
      requestEndedIn(500, { detail: [{ msg: "Boom", type: "internal_server_error" }] }),
    ).toEqual({ busy: true });
  });

  it("is over and not worth sending again when the request itself was refused", () => {
    const refused = { detail: [{ msg: "flagged", type: "content_policy_violation" }] };
    expect(requestEndedIn(422, refused)).toEqual({ busy: false });
    expect(requestEndedIn(404, null)).toEqual({ busy: false });
  });

  it("is priced at the listed unit price of the endpoint asked for, in dollars, when positive", () => {
    const endpoint = "google/gemini-omni-flash/v1.2/image-to-video";
    const listing = (entry: Record<string, unknown>) => ({
      prices: [{ endpoint_id: endpoint, unit: "seconds", currency: "USD", ...entry }],
      next_cursor: null,
      has_more: false,
    });
    expect(unitPriceFrom(listing({ unit_price: 0.0273 }), endpoint)).toBe(0.0273);
    expect(
      unitPriceFrom(listing({ unit_price: 0.0273 }), "fal-ai/veo3.1/image-to-video"),
    ).toBeNull();
    expect(unitPriceFrom(listing({ unit_price: 0 }), endpoint)).toBeNull();
    expect(unitPriceFrom(listing({}), endpoint)).toBeNull();
    expect(unitPriceFrom(listing({ unit_price: 0.0273, currency: "EUR" }), endpoint)).toBeNull();
    expect(unitPriceFrom({ detail: "Forbidden" }, endpoint)).toBeNull();
  });
});

describe("a provider's refusal", () => {
  it("is told in the provider's own words, whichever shape they come in", () => {
    expect(errorMessage({ detail: "User is locked. Reason: Exhausted balance." }, 403)).toBe(
      "User is locked. Reason: Exhausted balance.",
    );
    expect(errorMessage({ message: "Invalid key" }, 401)).toBe("Invalid key");
    expect(errorMessage({ detail: [{ msg: "field required" }] }, 422)).toBe(
      '[{"msg":"field required"}]',
    );
    expect(errorMessage(null, 403)).toBe("Lỗi 403");
  });

  it("keeps the reason and the status of an upload the provider refused", () => {
    const refused = Object.assign(new Error("Forbidden"), {
      status: 403,
      body: { detail: "User is locked. Reason: Exhausted balance." },
    });
    const told = withProviderReason(refused) as Error & { status: number };
    expect(told.message).toBe("User is locked. Reason: Exhausted balance.");
    expect(told.status).toBe(403);
  });

  it("leaves an upload that never reached the provider as it was", () => {
    const offline = new TypeError("fetch failed");
    expect(withProviderReason(offline)).toBe(offline);
  });
});

describe("a finished request's status", () => {
  it("says the request failed when it carries an error", () => {
    const failed = { status: "COMPLETED", error: "Runner crashed", error_type: "runner_error" };
    expect(failureInStatus(failed)).toBe("Runner crashed");
    expect(failureInStatus({ status: "COMPLETED", error_type: "runner_error" })).toBe(
      "runner_error",
    );
  });

  it("is worth sending again only when the service itself had trouble", () => {
    const failed = (error_type: string) => ({ status: "COMPLETED", error: "x", error_type });
    expect(failedBrieflyInStatus(failed("downstream_service_unavailable"))).toBe(true);
    expect(failedBrieflyInStatus(failed("runner_disconnected"))).toBe(true);
    expect(failedBrieflyInStatus(failed("content_policy_violation"))).toBe(false);
    expect(failedBrieflyInStatus({ status: "COMPLETED", error_type: "runner_error" })).toBe(true);
    expect(failedBrieflyInStatus({ status: "IN_PROGRESS", error_type: "runner_error" })).toBe(
      false,
    );
  });

  it("says nothing failed for a plain completed or running request", () => {
    expect(failureInStatus({ status: "COMPLETED", logs: [] })).toBeNull();
    expect(failureInStatus({ status: "IN_PROGRESS", error: "x" })).toBeNull();
  });
});

describe("cancelling an overdue request", () => {
  it("is free only when fal confirms the request was still queued", () => {
    expect(cancelOutcome(200, { status: "OK" })).toBe("removed");
    expect(cancelOutcome(202, { status: "CANCELLATION_REQUESTED" })).toBe("may-complete");
    expect(cancelOutcome(400, { status: "ALREADY_COMPLETED" })).toBe("completed");
    expect(cancelOutcome(500, null)).toBe("unknown");
    expect(mayStillBeBilled("removed")).toBe(false);
    for (const outcome of ["may-complete", "completed", "unknown"] as const) {
      expect(mayStillBeBilled(outcome)).toBe(true);
    }
  });
});

describe("stopping a video", () => {
  it("withdraws only a request fal has not started, so work being paid for is never aborted", () => {
    expect(outcomeOnceStarted("IN_QUEUE")).toBeNull();
    expect(outcomeOnceStarted("IN_PROGRESS")).toBe("may-complete");
    expect(outcomeOnceStarted("COMPLETED")).toBe("completed");
    expect(outcomeOnceStarted(undefined)).toBe("unknown");
  });
});
