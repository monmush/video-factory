import { CORE_ANGLES, type CoreAngle } from "./ipc";
import type { PictureShape } from "./picture-models";

export const MAX_PICTURE_PROMPT_CHARS = 2000;

export type PictureKind = "environment" | "character";

export const isPictureKind = (kind: unknown): kind is PictureKind =>
  kind === "environment" || kind === "character";

export const PLACE_CHANGES = ["other-angle", "morning", "sunset", "night"] as const;
export type PlaceChange = (typeof PLACE_CHANGES)[number];
export type PictureChange = PlaceChange | CoreAngle;

export const changesFor = (kind: PictureKind): readonly PictureChange[] =>
  kind === "environment" ? PLACE_CHANGES : CORE_ANGLES;

export const isChangeFor = (kind: PictureKind, change: unknown): change is PictureChange =>
  changesFor(kind).includes(change as PictureChange);

export function cleanPictureText(text: unknown): string {
  if (typeof text !== "string") return "";
  const collapsed = text.normalize("NFC").replace(/\s+/g, " ").trim();
  return [...collapsed].slice(0, MAX_PICTURE_PROMPT_CHARS).join("").trim();
}

const NO_PEOPLE =
  "No people and no parts of people anywhere in the frame, also not in mirrors, photos or screens.";

const NEW_PLACE_RULES = [
  NO_PEOPLE,
  "No packaged goods for sale: no retail boxes, bags, pouches, or bottles and jars with product labels.",
  "No text, no logos, no watermark.",
].join(" ");

const SAME_PLACE_RULES = [
  NO_PEOPLE,
  "Keep every sign, logo and lettering that belongs to the place exactly as it appears in the reference; if it is not clearly readable, keep that area plain rather than inventing new text.",
  "Add no packaged goods, no new text, no watermark.",
].join(" ");

const CHARACTER_RULES = [
  "Exactly one person, no other people.",
  "Keep any logo or lettering on the clothing exactly as it appears in the reference; if it is not clearly readable, keep that area plain rather than inventing new text.",
  "No text overlays, no watermark.",
].join(" ");

const FRAME: Readonly<Record<PictureShape, string>> = {
  "9:16": "vertical",
  "1:1": "square",
  "16:9": "horizontal",
};

const PLACE_CHANGE_TEXT: Readonly<Record<PlaceChange, string>> = {
  "other-angle":
    "Move the camera to another spot in the same place and turn it, so the view is clearly not the reference view: what is in the foreground, which wall is behind and the direction of the floor lines all differ. Every piece of furniture and every object stays where it is in the place.",
  morning: "Morning light, soft sunlight coming in.",
  sunset: "Warm orange light of sunset.",
  night: "Night time, the place lit by warm indoor lights.",
};

const ANGLE_TEXT: Readonly<Record<CoreAngle, string>> = {
  closeup:
    "Head-and-shoulders portrait, facing the camera directly, eyes to camera, relaxed neutral expression. The face fills most of the frame.",
  "three-quarter":
    "Three-quarter view: face and body turned about 45 degrees toward the right side of the frame, framed from the waist up.",
  "full-body":
    "Full body standing, entire figure visible from head to feet, facing the camera, arms relaxed.",
};

const changeText = (change: PictureChange): string =>
  change in PLACE_CHANGE_TEXT
    ? PLACE_CHANGE_TEXT[change as PlaceChange]
    : ANGLE_TEXT[change as CoreAngle];

const quoted = (text: string) => JSON.stringify(text);

export interface PicturePromptAsk {
  kind: PictureKind;
  name: string;
  text: string;
  shape: PictureShape;
  fromReference: boolean;
  change: PictureChange | null;
}

const join = (parts: (string | false)[]) => parts.filter(Boolean).join(" ");

function placePrompt(ask: PicturePromptAsk, name: string, text: string): string {
  const frame = FRAME[ask.shape];
  if (ask.fromReference) {
    return join([
      "Use the reference picture as the place to show.",
      "Keep exactly the same place: the same architecture, layout, furniture, materials and colours.",
      `Frame it to fill the ${frame} output naturally, with usable floor space and depth, eye-level camera.`,
      text && `The place is described as: ${quoted(text)}. Stay true to the reference.`,
      ask.change
        ? `${changeText(ask.change)} Change nothing else.`
        : "Make no change beyond the framing.",
      "Keep it a realistic photograph.",
      SAME_PLACE_RULES,
    ]);
  }
  return join([
    "A realistic photograph of a real place, shown empty as a location for staging short video scenes.",
    `Natural light, ${frame} framing with usable floor space and depth, eye-level camera.`,
    NEW_PLACE_RULES,
    name && `The place is called ${quoted(name)}.`,
    text && `The place is described as: ${quoted(text)}.`,
  ]);
}

function characterPrompt(ask: PicturePromptAsk, name: string, text: string): string {
  const frame = FRAME[ask.shape];
  if (ask.fromReference) {
    return join([
      "The reference picture shows one person. Create a new photorealistic photo of exactly the same person:",
      "identical face, age, skin, hair, facial hair, body proportions, and the identical outfit, colours and accessories.",
      ask.change ? changeText(ask.change) : `Keep the pose and framing, refit to a ${frame} frame.`,
      text &&
        `The person is described as: ${quoted(text)}. Where the description and the reference differ, keep the face and body of the reference.`,
      "Plain light grey studio background, soft even lighting, no props.",
      CHARACTER_RULES,
    ]);
  }
  return join([
    `A realistic studio photograph of one person, in a ${frame} frame, as a character reference for short videos.`,
    "Full body standing, facing the camera, arms relaxed, plain light grey background, soft even lighting, no props.",
    CHARACTER_RULES,
    name && `The person is called ${quoted(name)}.`,
    text && `The person is described as: ${quoted(text)}.`,
  ]);
}

export function picturePrompt(ask: PicturePromptAsk): string {
  const name = cleanPictureText(ask.name);
  const text = cleanPictureText(ask.text);
  return ask.kind === "environment"
    ? placePrompt(ask, name, text)
    : characterPrompt(ask, name, text);
}
