import { FAST_FROM_SYLLABLES_A_SECOND } from "./pace";

export const NO_CAPTIONS = "No captions, subtitles, watermarks or any text on screen.";
export const CLEAN_FOOTAGE =
  "Every frame is clean, unedited camera footage that looks exactly like the reference image, with nothing laid over the picture.";

const isNegative = (key: string) => /negative/i.test(key);

function promptKey(input: Record<string, unknown>): string | undefined {
  if (typeof input.prompt === "string") return "prompt";
  return Object.keys(input).find((k) => /prompt/i.test(k) && !isNegative(k));
}

export function withCleanFrame(input: Record<string, unknown>): Record<string, unknown> {
  const key = promptKey(input);
  const text = key ? input[key] : undefined;
  if (!key || typeof text !== "string") return input;
  if (Object.keys(input).some(isNegative)) {
    return text.includes(NO_CAPTIONS)
      ? input
      : { ...input, [key]: `${text.trim()} ${NO_CAPTIONS}` };
  }
  const plain = text.replace(NO_CAPTIONS, "").replace(/\s+/g, " ").trim();
  const clean = plain.includes(CLEAN_FOOTAGE) ? plain : `${plain} ${CLEAN_FOOTAGE}`.trim();
  return clean === text ? input : { ...input, [key]: clean };
}

const SHOT_PROMPT = `The person speaks naturally with subtle head movement and natural expression. Keep the face, hair and outfit faithful to the reference image; the camera stays steady unless a camera move is described. ${CLEAN_FOOTAGE}`;
const LISTEN_PROMPT = `The person listens silently with the mouth closed, reacting only with the eyes, brows and a slight head movement. Keep the face, hair and outfit faithful to the reference image; the camera stays steady unless a camera move is described. ${CLEAN_FOOTAGE}`;

export const background = (ambient?: string) =>
  ambient
    ? `The place behind them stays exactly the same, with gentle natural motion: ${ambient.replace(/[.\s]+$/, "")}. Nothing new appears.`
    : "Keep the place behind them faithful to the reference image.";

export const speakPrompt = (listening: boolean, ambient: string | undefined, extra?: string) =>
  [listening ? LISTEN_PROMPT : SHOT_PROMPT, background(ambient), extra?.trim()]
    .filter(Boolean)
    .join(" ");

export const correctionLine = (note?: string) =>
  note ? `Important correction, follow it exactly: ${note}` : "";

export const rejectedAttemptLine = (frame: { redone?: boolean; check?: string }) =>
  frame.redone && frame.check
    ? `A previous attempt was rejected because it showed: ${frame.check}. Avoid that.`
    : "";

export const withCorrection = (prompt: string, note?: string) =>
  [prompt, correctionLine(note)].filter(Boolean).join(" ");

export const MOTION_OF_A_STILL_MOMENT =
  "The moment in the picture comes alive: the people breathe, blink and shift slightly, anything loose in the place stirs gently, and the camera pushes in slowly. Nobody speaks.";

export const STILL_FORMAT = "Make a vertical 9:16 photograph.";
export const STILL_IDENTITY =
  "Keep every person identical to their reference photos: same face, age, hair, outfit and accessories, with any logo or lettering on their clothing kept exactly as in the photos or left plain.";
export const STILL_BEFORE_SPEAKING = "Mouth closed, hands away from the face.";
export const stillBeforeSpeakingWith = (main: string) =>
  `${main} has the mouth closed and the hands away from the face; nobody else's mouth is clearly visible.`;
export const STILL_NO_TEXT = "No added text, signs, labels or packaging anywhere.";
export const STILL_NO_TEXT_BUT_THE_PRODUCT =
  "No added text, signs, labels or other packaging anywhere; the only lettering is what is printed on the product itself.";

export const PRODUCT_FIDELITY =
  "The product photos show the real product, possibly from several angles, open and closed, or more than once: they are all the same product. Reproduce its shape, proportions, colours, material, label layout, lettering, pattern and logo exactly as in the photos, and invent no text, logo or decoration on it. Show it once unless the description asks for more.";
export const PRODUCT_PHOTO_PEOPLE =
  "Any person, hand or background in a product photo is there only to show the product's real size and the viewing angle: never copy that person, their hand, their clothes or those surroundings into the picture.";
export const PRODUCT_IN_THE_SCENE =
  "The product belongs to the scene: it is lit by the scene's own light, casts its own shadow and rests on the surface or in the hand with real contact.";
export const PRODUCT_KEPT_IN_MOTION =
  "The product keeps exactly the shape, label, lettering, pattern and logo it has in the first frame for the whole shot.";

const PRODUCT_REAL_SIZE =
  "Draw the product at its real-life size next to the people, hands and objects around it, judged from the product photos and from what is known about it:";
const SIZE_FROM_DESCRIPTION_MAX = 400;

export interface ProductSize {
  name: string;
  sizeNote: string | null;
  description: string;
}

const cutTo = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trim()}…`;
};

const whatIsKnown = (p: ProductSize) =>
  p.sizeNote?.trim() || cutTo(p.description, SIZE_FROM_DESCRIPTION_MAX);

export function productSizeSentence(asked: string | null, products: ProductSize[]): string {
  if (asked?.trim())
    return `Size of the product in this picture: ${asked.trim().replace(/[.\s]+$/, "")}.`;
  const known = products.filter((p) => whatIsKnown(p));
  if (!known.length) return PRODUCT_REAL_SIZE.replace(/:$/, ".");
  const notes =
    known.length === 1
      ? whatIsKnown(known[0] as ProductSize)
      : known.map((p) => `${p.name}: ${whatIsKnown(p)}`).join(" ");
  return `${PRODUCT_REAL_SIZE} ${asSentence(notes)}`;
}

const AFTER_SPEAKING: Record<string, string> = {
  cười: "then they laugh",
  "cười khẽ": "then they laugh softly",
  "thở dài": "then they sigh",
};

const SPEAKS_ALONE =
  "The person in the picture speaks to someone just out of frame, starting right away.";
const SPEAKS_AMONG_OTHERS =
  "The main person in the picture speaks, starting right away; everyone else stays silent and still, with their mouths closed.";
const SPEECH_FAITHFUL =
  "Keep the face, hair and outfit faithful to the reference image; the camera stays steady unless a camera move is described.";
const SPEECH_SOUND =
  "The only sound is their voice and the natural quiet sound of the room; no music.";
const SAYS_ONLY_THAT =
  "They say exactly these words once, in this order, with no other word and no repetition. After that they close the mouth and stay silent, holding their expression, until the clip ends.";
const opensOnImage = (image: string) =>
  `The scene, the people, their clothes, the light and the framing are exactly those of ${image}, and the clip opens on that picture.`;
const voiceOfAudio = (audio: string) =>
  `The speaker's voice is the voice heard in ${audio}, with the same timbre, pitch, age and accent. ${audio} is only a sample of that voice: never repeat its words.`;

export interface SpeechInputNames {
  image: string;
  audio?: string;
}

const NUMBERED_INPUTS: SpeechInputNames = { image: "Image 1", audio: "Audio 1" };

const voiceDescribed = (voice: string, heard: boolean) =>
  voice.trim()
    ? `${heard ? "That voice" : "The speaker's voice"} is described as: "${voice.replace(/"/g, "'").trim()}".`
    : "";

export interface SpeechPromptInput {
  people: number;
  words: string;
  cue: string | null;
  voice: string;
  motion?: string;
  ambient?: string;
  pace?: number;
  names?: SpeechInputNames;
  showsProduct?: boolean;
}

const BRISK_DELIVERY =
  "They speak at a brisk, natural conversational pace, with no pauses between phrases.";
const FAST_DELIVERY =
  "They speak fast and energetically, like a short social video, with no pauses between phrases.";

const delivery = (pace: number | undefined) =>
  pace === undefined ? "" : pace < FAST_FROM_SYLLABLES_A_SECOND ? BRISK_DELIVERY : FAST_DELIVERY;

const asSentence = (text: string) => {
  const t = text.trim();
  return !t || /[.!?]$/.test(t) ? t : `${t}.`;
};

export function speechPrompt(input: SpeechPromptInput): string {
  const after = input.cue ? AFTER_SPEAKING[input.cue] : undefined;
  const said = `They say: "${input.words}"${after ? `, ${after}.` : ""}`;
  const names = input.names ?? NUMBERED_INPUTS;
  return [
    input.people > 1 ? SPEAKS_AMONG_OTHERS : SPEAKS_ALONE,
    opensOnImage(names.image),
    asSentence(input.motion ?? ""),
    said,
    SAYS_ONLY_THAT,
    delivery(input.pace),
    names.audio ? voiceOfAudio(names.audio) : "",
    voiceDescribed(input.voice, Boolean(names.audio)),
    background(input.ambient),
    SPEECH_SOUND,
    SPEECH_FAITHFUL,
    input.showsProduct ? PRODUCT_KEPT_IN_MOTION : "",
    CLEAN_FOOTAGE,
  ]
    .filter(Boolean)
    .join(" ");
}

export function plannedMotion(prompt: unknown, listening: boolean, ambient?: string): string {
  if (typeof prompt !== "string") return "";
  const planned = speakPrompt(listening, ambient);
  return prompt.startsWith(planned) ? prompt.slice(planned.length).trim() : "";
}
