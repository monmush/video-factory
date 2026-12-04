import { describe, expect, it } from "vitest";
import {
  describeMode,
  holdBlock,
  pictureTask,
  type ReferenceChoice,
  referenceAfterAdd,
  referenceAfterRemove,
  referenceAfterReplace,
  warnsOfNewSubject,
} from "./picture-composer";

type Choice = ReferenceChoice<string>;

describe("reference rules", () => {
  it("makes the first picture the reference, and leaves a chosen one alone after that", () => {
    expect(referenceAfterAdd(null as Choice, [], "a", false)).toEqual({ slot: "a" });
    expect(referenceAfterAdd({ slot: "a" } as Choice, ["a"], "b", true)).toEqual({ slot: "a" });
    expect(referenceAfterAdd(null as Choice, ["a"], "b", false)).toBeNull();
  });

  it("keeps an uploaded reference while pictures are added, and moves to the main picture once one is made from it", () => {
    const outside: Choice = { outside: "ref.png" };
    expect(referenceAfterAdd(outside, [], "a", false)).toBe(outside);
    expect(referenceAfterAdd(outside, [], "a", true)).toEqual({ slot: "a" });
    expect(referenceAfterAdd(outside, ["x"], "a", true)).toEqual({ slot: "x" });
  });

  it("falls back to the main picture when the reference picture is removed", () => {
    expect(referenceAfterRemove({ slot: "b" } as Choice, ["a", "c"], "b")).toEqual({ slot: "a" });
    expect(referenceAfterRemove({ slot: "b" } as Choice, [], "b")).toBeNull();
    expect(referenceAfterRemove({ slot: "a" } as Choice, ["a"], "b")).toEqual({ slot: "a" });
  });

  it("follows a picture that is replaced by its cleaned version", () => {
    expect(referenceAfterReplace({ slot: "a" } as Choice, "a", "z")).toEqual({ slot: "z" });
    expect(referenceAfterReplace({ slot: "b" } as Choice, "a", "z")).toEqual({ slot: "b" });
  });
});

describe("pictureTask and holdBlock", () => {
  it("makes from text without a reference and edits with one, even with no text", () => {
    expect(pictureTask(true, false)).toBe("from-text");
    expect(pictureTask(true, true)).toBe("from-reference");
    expect(pictureTask(false, true)).toBe("from-reference");
    expect(pictureTask(false, false)).toBeNull();
  });

  it("stops the hold at four pictures or with nothing to make from", () => {
    expect(holdBlock({ pictures: 4, hasText: true, hasReference: true })).toBe("full");
    expect(holdBlock({ pictures: 1, hasText: false, hasReference: false })).toBe("nothing-to-use");
    expect(holdBlock({ pictures: 3, hasText: false, hasReference: true })).toBeNull();
  });

  it("warns that a new picture will show something else only when pictures exist without a reference", () => {
    expect(warnsOfNewSubject({ pictures: 2, hasReference: false })).toBe(true);
    expect(warnsOfNewSubject({ pictures: 0, hasReference: false })).toBe(false);
    expect(warnsOfNewSubject({ pictures: 2, hasReference: true })).toBe(false);
    expect(warnsOfNewSubject({ pictures: 4, hasReference: false })).toBe(false);
  });
});

describe("describeMode", () => {
  it("details the user's text when there is some, else describes the pictures", () => {
    expect(describeMode(true, 0)).toBe("more-detail");
    expect(describeMode(false, 2)).toBe("from-pictures");
    expect(describeMode(false, 0)).toBeNull();
  });
});
