import { describe, expect, it } from "vitest";
import { pickRange, withPicked, withSaved } from "./download";

type Job = { status: string; final?: string; cutRev?: number; picked?: true; savedAt?: string };

const made = (final = "final.mp4"): Job => ({ status: "done", final });
const AT = "2026-12-02T10:00:00.000Z";

describe("selecting and saving a video", () => {
  it("selects only a finished video", () => {
    expect(withPicked(made(), true).picked).toBe(true);
    expect(() => withPicked({ status: "running" }, true)).toThrow();
    expect(withPicked({ status: "running", picked: true }, false)).toEqual({ status: "running" });
  });

  it("marks the saved cut and lets go of its selection", () => {
    expect(withSaved({ ...made(), picked: true }, made(), AT)).toEqual({
      ...made(),
      savedAt: AT,
    });
  });

  it("leaves a video alone when the saved file is no longer its cut", () => {
    const fixed: Job = { ...made("final-r1.mp4"), picked: true };
    expect(withSaved(fixed, made(), AT)).toBe(fixed);
  });

  it("marks a cut whose subtitles were switched while it was being saved", () => {
    const copied: Job = { ...made("final-r1.mp4"), cutRev: 1 };
    const recut: Job = { ...made("final-r1-plain.mp4"), cutRev: 1, picked: true };
    expect(withSaved(recut, copied, AT)).toEqual({
      ...copied,
      final: "final-r1-plain.mp4",
      savedAt: AT,
    });
    const remade: Job = { ...made("final-r2.mp4"), cutRev: 2, picked: true };
    expect(withSaved(remade, copied, AT)).toBe(remade);
  });
});

describe("selecting a range with shift-click", () => {
  const order = ["a", "b", "c", "d", "e"];

  it("applies the clicked anchor's state to every video between it and the target", () => {
    expect(pickRange(order, "d", { scriptId: "b", picked: false }, "a")).toEqual({
      scriptIds: ["b", "c", "d"],
      picked: false,
    });
    expect(pickRange(order, "a", { scriptId: "c", picked: true }, "e")).toEqual({
      scriptIds: ["a", "b", "c"],
      picked: true,
    });
  });

  it("starts from the current video and ticks when no tile was clicked", () => {
    expect(pickRange(order, "b", null, "d")).toEqual({ scriptIds: ["b", "c", "d"], picked: true });
  });

  it("starts from the current video when the clicked anchor is no longer offered", () => {
    expect(pickRange(order, "e", { scriptId: "gone", picked: false }, "c")).toEqual({
      scriptIds: ["c", "d", "e"],
      picked: true,
    });
  });
});
