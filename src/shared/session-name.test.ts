import { describe, expect, it } from "vitest";
import { automaticSessionName, isAutomaticSessionName, sessionLabel } from "./session-name";

describe("automatic session names", () => {
  it("recognises every name the store makes on its own", () => {
    const day = new Date(2026, 11, 8);
    expect(isAutomaticSessionName(automaticSessionName(day, 0))).toBe(true);
    expect(isAutomaticSessionName(automaticSessionName(day, 1))).toBe(true);
    expect(isAutomaticSessionName(automaticSessionName(new Date(2026, 0, 1), 4))).toBe(true);
  });

  it("numbers a later batch of the same day in brackets", () => {
    expect(automaticSessionName(new Date(2026, 11, 8), 1)).toMatch(/^Video \S+ \(2\)$/);
  });

  it("recognises the zero-padded dates and dotted numbers already saved in workspaces", () => {
    expect(isAutomaticSessionName("Video 01/12/2026")).toBe(true);
    expect(isAutomaticSessionName("Video 30/11/2026 · 2")).toBe(true);
    expect(isAutomaticSessionName("Video 30/11/2026 (2)")).toBe(true);
  });

  it("treats a name the operator typed as theirs", () => {
    expect(isAutomaticSessionName("Video Tết")).toBe(false);
    expect(isAutomaticSessionName("Video 8/12/2026 bản hai")).toBe(false);
    expect(isAutomaticSessionName("Video 8/12/2026 (bản hai)")).toBe(false);
  });
});

describe("sessionLabel", () => {
  it("shows the first script title and how many other titles there are", () => {
    expect(sessionLabel({ name: "Video 30/11/2026" }, ["Ấm trà nhạt", "Quên ngày cưới"])).toBe(
      "Ấm trà nhạt +1",
    );
  });

  it("counts a title made twice once", () => {
    expect(sessionLabel({ name: "Video 30/11/2026 · 2" }, ["Ấm trà nhạt", "Ấm trà nhạt"])).toBe(
      "Ấm trà nhạt",
    );
  });

  it("keeps a typed name over the titles", () => {
    expect(sessionLabel({ name: "Quảng cáo Tết", request: "5 video Tết" }, ["Ấm trà nhạt"])).toBe(
      "Quảng cáo Tết",
    );
  });

  it("shows the first line of the request while there are no titles", () => {
    expect(
      sessionLabel({ name: "Video 30/11/2026", request: "  5 video về Tết\nGiọng vui" }, ["", " "]),
    ).toBe("5 video về Tết");
  });

  it("keeps the automatic name with neither titles nor request", () => {
    expect(sessionLabel({ name: "Video 30/11/2026" }, [])).toBe("Video 30/11/2026");
  });
});
