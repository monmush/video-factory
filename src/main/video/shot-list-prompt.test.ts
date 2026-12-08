import { describe, expect, it } from "vitest";
import type { MaterialOffer } from "../../shared/material-offer";
import DIRECTOR_PROMPT from "./director-prompt.md?raw";
import { forSpeaker, seriesDirectionSlot, shotListPrompt } from "./shot-list-prompt";

const BASE = "Direct this script.\n## Output\nold output";
const VIDEO = { direction: "none" };
const NAMES = new Map([
  ["a", "An"],
  ["b", "Ba"],
]);

const OFFER: MaterialOffer = {
  scene: {
    key: "scene-1",
    framing: "Wide shot at eye level",
    description: "An and Ba sit at the stone table.",
    people: ["a", "b"],
    seats: [
      { characterId: "a", side: "left", looks: "frame_right", behind: "a stone wall" },
      { characterId: "b", side: "right", looks: "frame_left", behind: "a red door" },
    ],
    props: [{ name: "teapot", where: "on the table" }],
  },
  pictures: [
    {
      alias: "k1",
      key: "x",
      kind: "action",
      characterId: null,
      people: [],
      framing: "close",
      description: "Steam | rises.",
      clip: { seconds: 3.04, motion: "Steam curls up." },
    },
  ],
};

describe("the staging prompt and the series' material", () => {
  it("leaves no trace of the material slot when there is nothing to offer", () => {
    const prompt = shotListPrompt(BASE, VIDEO);
    expect(prompt).not.toMatch(/\{\{|What this series already has/);
    expect(prompt).not.toMatch(/\n\n\n/);
    expect(prompt).toMatch(/reference photos\.\n\n### Routes/);
    expect(prompt).toMatch(/contains music or voices\.\n$/);
    const off = shotListPrompt(BASE, {
      ...VIDEO,
      reuse: false,
      material: { offer: OFFER, names: NAMES },
    });
    expect(off).toBe(prompt);
  });

  it("asks the video that creates the scene for a neutral master, and a scene replaces that ask", () => {
    const creates = shotListPrompt(BASE, {
      ...VIDEO,
      reuse: true,
      material: { offer: null, names: NAMES },
    });
    const section = creates.indexOf("### This video sets the series' scene");
    expect(section).toBeGreaterThan(creates.indexOf("### Pictures"));
    expect(section).toBeLessThan(creates.indexOf("### Routes"));
    expect(creates).toMatch(/hands empty/);
    expect(creates).not.toMatch(/\n\n\n/);
    expect(creates).toMatch(/contains music or voices\.\n$/);
    const given = shotListPrompt(BASE, {
      ...VIDEO,
      reuse: true,
      material: { offer: OFFER, names: NAMES },
    });
    expect(given).not.toMatch(/sets the series' scene/);
    expect(given).toMatch(/### What this series already has/);
  });

  it("offers the master's own clip", () => {
    const withClip: MaterialOffer = {
      ...OFFER,
      scene: {
        ...(OFFER.scene as NonNullable<MaterialOffer["scene"]>),
        clip: { seconds: 4.26, motion: "m" },
      },
    };
    const prompt = shotListPrompt(BASE, {
      ...VIDEO,
      reuse: true,
      material: { offer: withClip, names: NAMES },
    });
    expect(prompt).toContain(
      "list a new picture for it.\n\nThe master already has its moving clip of 4.2 s: a `motion` shot that starts from `master` and is about as long as the clip (up to one second shorter, never longer) replays it. Write that shot's `motion` as null. A shot of another length gets its own `motion`.",
    );
  });

  it("places the offer between the picture rules and the routes, and checks it at the end", () => {
    const prompt = shotListPrompt(BASE, {
      ...VIDEO,
      reuse: true,
      material: { offer: OFFER, names: NAMES },
    });
    const section = prompt.indexOf("### What this series already has");
    expect(section).toBeGreaterThan(prompt.indexOf("### Pictures"));
    expect(section).toBeLessThan(prompt.indexOf("### Routes"));
    expect(prompt).toMatch(/"character": "An",\n\s+"behind": "a stone wall",\n\s+"ambient": null/);
    expect(prompt).toContain("| k1 | action, moving, 3 s | – | close | Steam / rises. |");
    expect(prompt).not.toMatch(/\n\n\n/);
    expect(prompt).toMatch(
      /voices; every existing picture a shot names is in the table above; the first shot starts from a new picture\.\n$/,
    );
  });
});

describe("the series direction the director reads", () => {
  const lens = /looks straight into the lens/;
  const series = { guidance: "Bà kể chuyện trà." };

  it("tells the director a presenter looks into the lens, and nothing of the kind without a format", () => {
    const presenter = seriesDirectionSlot({ ...series, format: "presenter" });
    expect(presenter).toMatch(/^Bà kể chuyện trà\.\n/);
    expect(presenter).toMatch(lens);
    expect(seriesDirectionSlot(series)).toBe("Bà kể chuyện trà.");
    expect(seriesDirectionSlot({ ...series, format: "dialogue" })).toBe("Bà kể chuyện trà.");
    expect(seriesDirectionSlot(undefined)).toBe("none");
  });
});

describe("a format whose speaker is never on screen", () => {
  const tidy = (text: string) => {
    expect(text).not.toMatch(/\{\{[#/]/);
    expect(text).not.toMatch(/\n\n\n/);
    expect(text).not.toMatch(/[^\n]\n#+ /);
  };

  it("gives the director no speaker, listener or cast to stage", () => {
    const unseen = forSpeaker(DIRECTOR_PROMPT, true);
    tidy(unseen);
    expect(unseen).not.toMatch(/\| `speaker`|\| `listener`|Seats \(fixed|C8 Reactions|Faces carry/);
    expect(unseen).toMatch(/Narration \(locked, numbered; one narrator heard over the pictures/);
    const seen = forSpeaker(DIRECTOR_PROMPT, false);
    tidy(seen);
    expect(seen).toMatch(/\| `speaker`[\s\S]*Seats \(fixed[\s\S]*Dialogue \(locked, numbered\)/);
    expect(seen).not.toMatch(/narrat/i);
  });

  it("never tells the director a sound in square brackets is heard, since the voice reads none", () => {
    expect(forSpeaker(DIRECTOR_PROMPT, true)).not.toMatch(/square brackets/);
    expect(forSpeaker(DIRECTOR_PROMPT, false)).toMatch(/square brackets[\s\S]*it is heard/);
  });

  it("asks for pictures without people and shots that never speak", () => {
    const unseen = shotListPrompt(BASE, { ...VIDEO, speakerUnseen: true });
    tidy(unseen);
    expect(unseen).not.toMatch(/\| `speak`|character \| action|cast names|whole cast/);
    expect(unseen).toMatch(/"type": "wide \| detail"/);
    expect(unseen).toMatch(/"seats": \[\],/);
    const scene = shotListPrompt(BASE, {
      ...VIDEO,
      speakerUnseen: true,
      reuse: true,
      material: { offer: null, names: NAMES },
    });
    expect(scene).toMatch(/the place at rest with nobody in it/);
    const seen = shotListPrompt(BASE, VIDEO);
    tidy(seen);
    expect(seen).toMatch(/"type": "speaker \| listener \| wide \| detail"/);
  });
});
