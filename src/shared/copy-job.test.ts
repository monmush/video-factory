import { describe, expect, it } from "vitest";
import { copyCarries, stagingCarriesAsIs } from "./copy-job";
import type { DirectionEntry } from "./direction";
import { finished, NOW, plannedJob, WAN_3_MODELS } from "./job.fixture";
import { AUTO_MODELS } from "./models";
import type { RestageBasis } from "./restage";
import { onlyPlace } from "./series-place";
import { LINES } from "./shot-list.fixture";

const WISH: DirectionEntry = { want: "Ấm áp hơn", at: NOW };
const basis = { lines: LINES, productIds: [], list: {} } as unknown as RestageBasis;

describe("a copy of a script carries the free part of its video", () => {
  it("carries the staging, the wishes and the video's own models of a staged video", () => {
    const source = {
      ...plannedJob(),
      direction: [WISH],
      stagedDirection: [WISH],
      ownModels: { speech: "minimax-h3-max" as const, motion: "minimax-h3-max" as const },
    };
    expect(copyCarries(source, LINES, basis)).toEqual({
      direction: [WISH],
      ownModels: { speech: "minimax-h3-max", motion: "minimax-h3-max" },
      restageFrom: basis,
    });
  });

  it("carries the staging of a video that is already being made", () => {
    expect(copyCarries(finished(), LINES, basis)?.restageFrom).toBe(basis);
  });

  it("leaves the copy unstaged while the source is staged or its wishes are not staged yet", () => {
    const planning = { ...plannedJob(), planning: true };
    expect(copyCarries(planning, LINES, basis)).toBeNull();
    const unstagedWish = { ...plannedJob(), direction: [WISH], stagedDirection: [] };
    expect(copyCarries(unstagedWish, LINES, basis)).toEqual({ direction: [WISH] });
  });

  it("gives another take its own models even without staging, and nothing from an old video", () => {
    const models = {
      image: "gpt-image" as const,
      speech: "wan-3" as const,
      motion: "wan-3" as const,
    };
    expect(copyCarries(undefined, LINES, undefined, models)).toEqual({
      direction: [],
      ownModels: models,
    });
    expect(copyCarries({ ...finished(), dubbed: true }, LINES, basis, models)).toBeNull();
  });
});

describe("a copy with the same text takes the original's staging as it is", () => {
  const copy = { lines: LINES, productIds: [] };

  it("takes a staged original's scenes, also from a video already being made", () => {
    expect(stagingCarriesAsIs(plannedJob(), copy, onlyPlace("room"), WAN_3_MODELS)).toBe(true);
    expect(stagingCarriesAsIs(finished(), copy, onlyPlace("room"), WAN_3_MODELS)).toBe(true);
  });

  it("is a new staging when anything the scenes were made for differs", () => {
    const edited = [{ ...LINES[0], text: "Một câu khác hẳn" }, ...LINES.slice(1)] as typeof LINES;
    expect(
      stagingCarriesAsIs(plannedJob(), { ...copy, lines: edited }, onlyPlace("room"), WAN_3_MODELS),
    ).toBe(false);
    expect(stagingCarriesAsIs(plannedJob(), copy, onlyPlace("garden"), WAN_3_MODELS)).toBe(false);
    expect(stagingCarriesAsIs(plannedJob(), copy, onlyPlace("room"), AUTO_MODELS)).toBe(false);
    const unstagedWish = { ...plannedJob(), direction: [WISH], stagedDirection: [] };
    expect(stagingCarriesAsIs(unstagedWish, copy, onlyPlace("room"), WAN_3_MODELS)).toBe(false);
    expect(
      stagingCarriesAsIs(
        { ...plannedJob(), planning: true },
        copy,
        onlyPlace("room"),
        WAN_3_MODELS,
      ),
    ).toBe(false);
  });
});
