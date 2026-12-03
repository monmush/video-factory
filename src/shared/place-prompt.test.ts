import { describe, expect, it } from "vitest";
import { placePrompt } from "./place-prompt";

describe("placePrompt", () => {
  it("describes the place from the user's text with the place check's rules", () => {
    const prompt = placePrompt({ name: "Bếp", text: "Bếp nhỏ, đèn vàng", fromReference: false });
    expect(prompt).toContain('"Bếp nhỏ, đèn vàng"');
    expect(prompt).toMatch(/No people/);
    expect(prompt).toMatch(/No text, no logos/);
  });

  it("with a reference, applies only the asked change and keeps the place when nothing is asked", () => {
    const changed = placePrompt({ name: "Bếp", text: "Ban đêm", fromReference: true });
    expect(changed).toContain('"Ban đêm"');
    const kept = placePrompt({ name: "Bếp", text: "  ", fromReference: true });
    expect(kept).toMatch(/no change beyond the reframing/);
    expect(kept).toMatch(/No people/);
  });

  it("keeps quotes in the user's text from ending the quoted part early", () => {
    expect(placePrompt({ name: "", text: 'Quán "Mây"', fromReference: false })).toContain(
      '"Quán \\"Mây\\""',
    );
  });
});
