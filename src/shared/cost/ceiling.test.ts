import { describe, expect, it } from "vitest";
import { placed, plannedJob, running, spoken, withStills, withVoices } from "../job.fixture";
import { withoutSending, withSending } from "../request-reconcile";
import { type JobAction, nextActions, runThrough, type VideoJob } from "../video-job";
import { sendsRequest } from "../video-queue";
import { mayPayUnderCeiling } from "./budget";
import {
  committedUsd,
  continuedPastCeiling,
  heardWithinCeiling,
  heldAtCeiling,
  mayStartSend,
  refusedAtCeiling,
  sendPriceUsd,
  stepOfSend,
  stepPriceUsd,
  stuckAtCeiling,
  withinCeiling,
} from "./ceiling";
import { NO_MEASURED_RATES } from "./clip-rates";

const NOW = "2026-12-09T10:00:00.000Z";
const LATER = "2026-12-09T10:01:00.000Z";

const sendsOf = (job: VideoJob) => nextActions(job, new Set()).filter((a) => sendsRequest(job, a));

const paidFrames = (job: VideoJob): VideoJob => ({
  ...job,
  frames: job.frames.map((f) => ({ ...f, paidNeeded: true as const })),
});

function firstOf(job: VideoJob, kind: JobAction["kind"]): JobAction {
  const action = sendsOf(job).find((a) => a.kind === kind);
  if (!action) throw new Error(`no ${kind}`);
  return action;
}

const stepOf = (action: JobAction) => {
  const step = stepOfSend(action);
  if (!step) throw new Error("not a send");
  return step;
};

describe("the ceiling while making", () => {
  const job = paidFrames(running(withVoices(plannedJob())));
  const frame = firstOf(job, "frame");
  const framePrice = sendPriceUsd(job, frame, NO_MEASURED_RATES);

  it("lets every step through without a ceiling", () => {
    expect(withinCeiling(job, [...sendsOf(job), ...sendsOf(job)], NO_MEASURED_RATES).held).toEqual(
      [],
    );
  });

  it("holds the steps that would pass the ceiling, counting the ones let through before", () => {
    const capped = { ...job, ceilingUsd: framePrice };
    const pass = withinCeiling(capped, [frame, frame], NO_MEASURED_RATES);
    expect(pass.allowed).toEqual([frame]);
    expect(pass.held).toEqual([frame]);
  });

  it("counts sends still underway before letting another through", () => {
    const capped = { ...job, ceilingUsd: framePrice * 1.5 };
    expect(withinCeiling(capped, [frame], NO_MEASURED_RATES).allowed).toEqual([frame]);
    const underway = [{ action: frame, priceUsd: framePrice }];
    expect(withinCeiling(capped, [frame], NO_MEASURED_RATES, underway).held).toEqual([frame]);
  });
});

function otherFrame(job: VideoJob): JobAction {
  const frame = job.frames[1];
  if (!frame) throw new Error("no second frame");
  return { kind: "frame", frame: frame.id };
}

describe("a send whose answer was lost", () => {
  const job = { ...paidFrames(running(withVoices(plannedJob()))), ceilingUsd: 1 };
  const frame = firstOf(job, "frame");
  const price = stepPriceUsd(job, stepOf(frame), NO_MEASURED_RATES);
  const marked = withSending(job, stepOf(frame), "attempt-1", price);

  it("keeps its price counted once the send has ended without a request id", () => {
    expect(committedUsd(marked, NO_MEASURED_RATES)).toBeCloseTo(
      committedUsd(job, NO_MEASURED_RATES) + price,
    );
    const nearlyFull = {
      ...marked,
      ceilingUsd: committedUsd(marked, NO_MEASURED_RATES) + price / 2,
    };
    const other = otherFrame(nearlyFull);
    expect(withinCeiling(nearlyFull, [other], NO_MEASURED_RATES).held).toEqual([other]);
  });

  it("counts it once while the send is still underway", () => {
    const underway = [{ action: frame, priceUsd: price }];
    const roomForOneMore = {
      ...marked,
      ceilingUsd: committedUsd(marked, NO_MEASURED_RATES) + price,
    };
    const other = otherFrame(roomForOneMore);
    expect(withinCeiling(roomForOneMore, [other], NO_MEASURED_RATES, underway).allowed).toEqual([
      other,
    ]);
  });

  it("still lets the app ask what became of it when no room is left", () => {
    const full = { ...marked, ceilingUsd: 0 };
    expect(withinCeiling(full, [frame], NO_MEASURED_RATES).allowed).toEqual([frame]);
  });

  it("frees the money only once the send is known not to have happened", () => {
    expect(committedUsd(withoutSending(marked, stepOf(frame)), NO_MEASURED_RATES)).toBeCloseTo(
      committedUsd(job, NO_MEASURED_RATES),
    );
  });
});

describe("a step that may be free until it turns out to need paying", () => {
  const job = running(withVoices(plannedJob()));
  const frame = firstOf(job, "frame");
  const full = { ...job, ceilingUsd: committedUsd(job, NO_MEASURED_RATES) };

  it("lets a picture that may be reused run without room", () => {
    expect(withinCeiling(full, [frame], NO_MEASURED_RATES).allowed).toEqual([frame]);
  });

  it("lets a picture already found in Tư liệu run without room", () => {
    const reused = {
      ...full,
      frames: full.frames.map((f) => ({
        ...f,
        material: "m",
        materialFile: "m.png",
        paidNeeded: true as const,
      })),
    };
    expect(withinCeiling(reused, [frame], NO_MEASURED_RATES).allowed).toEqual([frame]);
  });

  it("refuses the paid send it turns into, and is held at its price after that", () => {
    expect(mayStartSend(full, stepOf(frame), [], NO_MEASURED_RATES)).toBe(false);
    const refused = refusedAtCeiling(full, stepOf(frame));
    const pass = withinCeiling(refused, [frame], NO_MEASURED_RATES);
    expect(pass.held).toEqual([frame]);
    expect(sendPriceUsd(refused, frame, NO_MEASURED_RATES)).toBeGreaterThan(0);
  });

  it("prices a moving clip at nothing while it replays one from Tư liệu, and in full once that is gone", () => {
    const made = placed(spoken(withStills(job)));
    const moving = made.shots.find((s) => s.route === "motion");
    if (!moving) throw new Error("no moving shot");
    const index = moving.index;
    const shot: JobAction = { kind: "submit-shot", index };
    const clip = { id: "m", file: "m.mp4", seconds: 3 };
    const replaying = {
      ...made,
      ceilingUsd: committedUsd(made, NO_MEASURED_RATES),
      shots: made.shots.map((s) => (s.index === index ? { ...s, materialClip: clip } : s)),
    };
    expect(withinCeiling(replaying, [shot], NO_MEASURED_RATES).allowed).toEqual([shot]);
    expect(mayStartSend(replaying, stepOf(shot), [], NO_MEASURED_RATES)).toBe(false);
    const gone = {
      ...replaying,
      shots: replaying.shots.map((s) =>
        s.index === index ? { ...s, materialClip: undefined } : s,
      ),
    };
    expect(withinCeiling(gone, [shot], NO_MEASURED_RATES).held).toEqual([shot]);
  });
});

describe("a video held at its ceiling", () => {
  const job = running(withVoices(plannedJob()));

  function stuck(given: VideoJob): VideoJob {
    const pass = withinCeiling(given, sendsOf(given), NO_MEASURED_RATES);
    expect(stuckAtCeiling(given, pass, new Set())).toBe(true);
    return heldAtCeiling(given, pass.held, NOW, NO_MEASURED_RATES);
  }

  it("always needs more than nothing, even when the plan costs nothing more to finish", () => {
    const refused = refusedAtCeiling(
      { ...job, ceilingUsd: committedUsd(job, NO_MEASURED_RATES) },
      stepOf(firstOf(job, "frame")),
    );
    const onlyThatFrame = {
      ...refused,
      frames: refused.frames.map((f, i) => (i === 0 ? f : { ...f, file: `${f.id}.png` })),
      voices: [],
      segments: [],
      shots: [],
      sounds: [],
    };
    const held = stuck(onlyThatFrame);
    expect(held.atCeiling?.neededUsd).toBeGreaterThan(0);
    const going = continuedPastCeiling(held, LATER);
    expect(withinCeiling(going, sendsOf(going), NO_MEASURED_RATES).held).toEqual([]);
  });

  it("is never resumed by holding to make every video, only by Tiếp tục", () => {
    const held = stuck({ ...paidFrames(job), ceilingUsd: 0 });
    const batch = runThrough(held, LATER);
    expect(batch.status).toBe("stopped");
    expect(batch.atCeiling).toEqual(held.atCeiling);
    const going = continuedPastCeiling(held, LATER);
    expect(going.status).toBe("waiting");
    expect(going.atCeiling).toBeUndefined();
  });
});

describe("a speaking clip cut off at its end", () => {
  const job = running(withVoices(plannedJob()));
  const first = job.segments?.[0];
  if (!first) throw new Error("no segment");
  const sent = {
    ...job,
    segments: job.segments?.map((s) =>
      s.id === first.id
        ? { ...s, state: "rendering" as const, model: "wan-3", requestId: "r", resultUrl: "u" }
        : s,
    ),
  };
  const heard = { clip: "c.mp4", clipSec: 4, speech: { start: 0.2, end: 4 }, cutOff: true };
  const segmentOf = (j: VideoJob) => j.segments?.find((s) => s.id === first.id);

  it("is asked again longer when the longer clip fits under the ceiling", () => {
    const roomy = { ...sent, ceilingUsd: 100 };
    expect(
      segmentOf(heardWithinCeiling(roomy, first.id, "u", heard, [], NO_MEASURED_RATES))?.state,
    ).not.toBe("done");
  });

  it("is kept when the longer clip would pass the ceiling, counting sends underway", () => {
    const asked = heardWithinCeiling(
      { ...sent, ceilingUsd: 100 },
      first.id,
      "u",
      heard,
      [],
      NO_MEASURED_RATES,
    );
    const longer = stepPriceUsd(asked, { segment: first.id }, NO_MEASURED_RATES);
    const tight = { ...sent, ceilingUsd: committedUsd(asked, NO_MEASURED_RATES) + longer };
    expect(
      segmentOf(heardWithinCeiling(tight, first.id, "u", heard, [], NO_MEASURED_RATES))?.state,
    ).not.toBe("done");
    const frame = { kind: "frame" as const, frame: "elsewhere" };
    const underway = [{ action: frame, priceUsd: 0.01 }];
    const kept = segmentOf(
      heardWithinCeiling(tight, first.id, "u", heard, underway, NO_MEASURED_RATES),
    );
    expect(kept?.state).toBe("done");
    expect(kept?.clip).toBe("c.mp4");
  });
});

describe("the ceiling's arithmetic", () => {
  it("lets no fraction of a cent through", () => {
    expect(mayPayUnderCeiling(1.299, 0.004, 1.3)).toBe(false);
    expect(mayPayUnderCeiling(0, 0.004, 0)).toBe(false);
    expect(mayPayUnderCeiling(1.296, 0.004, 1.3)).toBe(true);
    expect(mayPayUnderCeiling(0.1 + 0.2, 0.7, 1)).toBe(true);
  });
});
