import { describe, expect, it } from "vitest";
import type { ShotPlan } from "../../shared/shot-plan";
import { widePrompt } from "./scene-prompt";

const plan = (seats: ShotPlan["seats"]): ShotPlan => ({
  source: "rules",
  seats,
  props: [{ name: "a ceramic teapot", where: "on the counter" }],
  stateChanges: [],
  shots: [],
});

const ask = (seats: ShotPlan["seats"], people: Parameters<typeof widePrompt>[0]["people"]) =>
  widePrompt({
    plan: plan(seats),
    people,
    placePhotos: 2,
    moment: "Morning light falls across the counter.",
    productNames: [],
    placeNotes: "",
  })
    .filter(Boolean)
    .join(" ");

describe("the simpler request for the master picture", () => {
  it("asks for the place set as planned with nobody in it when no one is seated", () => {
    const text = ask([], []);
    expect(text).toMatch(/with nobody in it/);
    expect(text).toMatch(/a ceramic teapot \(on the counter\)/);
    expect(text).toMatch(/Moment: Morning light/);
    expect(text).not.toMatch(/seated|talking|face, age|faces small|one person each/);
  });

  it("seats the cast turned toward each other when there is one", () => {
    const text = ask(
      [{ characterId: "a", side: "left", looks: "frame_right", behind: "" }],
      [{ name: "An", side: "left", description: "" }],
    );
    expect(text).toMatch(/An sits on the left of the image/);
    expect(text).toMatch(/exactly these people seated in it/);
  });
});
