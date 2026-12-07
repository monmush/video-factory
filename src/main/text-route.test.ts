import { describe, expect, it } from "vitest";
import { readShotList, type ShotListAnswer } from "../shared/shot-list";
import { answer, CTX } from "../shared/shot-list.fixture";
import { NEEDS_OWN_AI } from "./agent/outside-policy";
import { asOutsideWork } from "./agent/outside-work";
import { type TextAiMode, textAsker } from "./text-route";
import { stageShotList } from "./video/staging";

const brokenSpeaker = (): ShotListAnswer => {
  const a = answer();
  (a.shots?.[0] as { route: string }).route = "still-move";
  return a;
};

function switchingProvider() {
  let mode: TextAiMode = "claude-code";
  const paid: string[] = [];
  const ask = textAsker({
    mode: () => mode,
    own: async () => {
      mode = "fal";
      return JSON.stringify(brokenSpeaker());
    },
    paid: async (input) => {
      paid.push(input.prompt);
      return JSON.stringify(answer());
    },
  });
  const staging = () =>
    stageShotList({
      prompt: "Direct this script.",
      ask: (request) => ask({ system: "", prompt: request, purpose: "video-plan" }),
      parse: (text) => JSON.parse(text),
      read: (a) => readShotList(a, CTX, { motion: false }),
      save: async () => undefined,
    });
  return { paid, staging };
}

describe("text work an outside agent started", () => {
  it("never reaches paid text when the setting changes between planning and correction", async () => {
    const { paid, staging } = switchingProvider();
    await asOutsideWork(() =>
      new Promise((resolve) => setTimeout(resolve, 0)).then(() => staging().catch(() => null)),
    );
    expect(paid).toEqual([]);
  });

  it("refuses with the plain sentence", async () => {
    const ask = textAsker({
      mode: () => "fal",
      own: async () => "",
      paid: async () => "",
    });
    await expect(
      asOutsideWork(() => ask({ system: "", prompt: "", purpose: "video-plan" })),
    ).rejects.toThrow(NEEDS_OWN_AI);
  });

  it("still uses paid text for the operator's own work", async () => {
    const { paid, staging } = switchingProvider();
    await staging();
    expect(paid.length).toBeGreaterThan(0);
  });
});
