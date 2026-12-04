import { describe, expect, it } from "vitest";
import { type PicturePromptAsk, picturePrompt } from "./picture-prompt";

const ask = (patch: Partial<PicturePromptAsk>): PicturePromptAsk => ({
  kind: "environment",
  name: "Bếp",
  text: "Bếp nhỏ, đèn vàng",
  shape: "9:16",
  fromReference: false,
  change: null,
  ...patch,
});

describe("picturePrompt", () => {
  it("describes a place from its description with the place check's rules, in the chosen frame", () => {
    const prompt = picturePrompt(ask({ shape: "16:9" }));
    expect(prompt).toContain('"Bếp nhỏ, đèn vàng"');
    expect(prompt).toMatch(/No people/);
    expect(prompt).toMatch(/No text, no logos/);
    expect(prompt).toMatch(/horizontal/);
  });

  it("with a reference, applies only the chosen change and keeps the place when none is chosen", () => {
    const changed = picturePrompt(ask({ fromReference: true, change: "night" }));
    expect(changed).toMatch(/Night time/);
    expect(changed).toMatch(/Change nothing else/);
    const kept = picturePrompt(ask({ fromReference: true, text: "  " }));
    expect(kept).toMatch(/no change beyond the framing/);
    expect(kept).toMatch(/No people/);
  });

  it("keeps a character the same person and turns them to the chosen angle", () => {
    const prompt = picturePrompt(
      ask({ kind: "character", fromReference: true, change: "closeup", text: "Cô gái 25 tuổi" }),
    );
    expect(prompt).toMatch(/exactly the same person/);
    expect(prompt).toMatch(/Head-and-shoulders/);
    expect(prompt).toContain('"Cô gái 25 tuổi"');
    expect(prompt).not.toMatch(/No people/);
  });

  it("keeps quotes in the user's text from ending the quoted part early", () => {
    expect(picturePrompt(ask({ name: "", text: 'Quán "Mây"' }))).toContain('"Quán \\"Mây\\""');
  });
});
