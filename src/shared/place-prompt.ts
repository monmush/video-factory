export const MAX_PLACE_PROMPT_CHARS = 1000;

export function cleanPlaceText(text: unknown): string {
  if (typeof text !== "string") return "";
  const collapsed = text.normalize("NFC").replace(/\s+/g, " ").trim();
  return [...collapsed].slice(0, MAX_PLACE_PROMPT_CHARS).join("").trim();
}

const RULES = [
  "No people and no parts of people anywhere in the frame, also not in mirrors, photos or screens.",
  "No product packaging, no boxes, bags, bottles or labels with lettering, no signs with lettering.",
  "No text, no logos, no watermark.",
].join(" ");

const quoted = (text: string) => JSON.stringify(text);

export interface PlacePromptAsk {
  name: string;
  text: string;
  fromReference: boolean;
}

export function placePrompt(ask: PlacePromptAsk): string {
  const name = cleanPlaceText(ask.name);
  const text = cleanPlaceText(ask.text);
  if (ask.fromReference) {
    return [
      "Use the reference picture as the place to show.",
      "Keep exactly the same place: the same architecture, layout, furniture, materials and colours.",
      "Reframe it to fill the vertical frame of the output naturally, with usable floor space and depth, eye-level camera.",
      text
        ? `Apply this change, written in Vietnamese: ${quoted(text)}. Change nothing else.`
        : "Make no change beyond the reframing.",
      "Keep it a realistic photograph.",
      RULES,
    ].join(" ");
  }
  return [
    "A realistic photograph of a real place, shown empty as a location for staging short video scenes.",
    "Natural light, vertical framing with usable floor space and depth, eye-level camera.",
    RULES,
    name ? `The place is called ${quoted(name)}.` : "",
    text ? `The place is described in Vietnamese as: ${quoted(text)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
