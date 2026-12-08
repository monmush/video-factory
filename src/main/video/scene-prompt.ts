import { productFreeProps, type ShotPlan, type Side } from "../../shared/shot-plan";

export const IDENTITY =
  "Identical face, age, skin, hair, facial hair, body proportions, outfit, colours and accessories as in their reference photos. Keep any logo or lettering on clothing exactly as in the references; if unreadable, keep that area plain.";

export const NO_PACKAGING =
  "No product packaging and no box, bag, pouch or label with lettering anywhere in the image.";

export const propsLine = (plan: ShotPlan, productNames: readonly string[]) => {
  const list = productFreeProps(plan.props, productNames);
  return list.length
    ? `Objects in the scene, each exactly once: ${list.map((p) => `${p.name} (${p.where})`).join("; ")}. No other objects on the table.`
    : "";
};

export interface SeatedPerson {
  name: string;
  side: Side;
  description: string;
}

const sideWord = (side: Side) => (side === "centre" ? "middle" : side);

export function widePrompt(input: {
  plan: ShotPlan;
  people: readonly SeatedPerson[];
  placePhotos: number;
  moment: string;
  productNames: readonly string[];
  placeNotes: string;
}): string[] {
  const { plan, people, placePhotos, moment, productNames, placeNotes } = input;
  const momentLine = moment ? `Moment: ${moment}` : "";
  if (!people.length) {
    return [
      `The ${placePhotos} photos show a place.`,
      "Create a new photorealistic vertical wide shot of exactly this place, the whole scene visible, with nobody in it.",
      propsLine(plan, productNames),
      momentLine,
      "Keep the place's furniture, materials and light as in its photos. No people and no faces anywhere. No text overlays.",
      NO_PACKAGING,
      placeNotes,
    ];
  }
  return [
    `The first ${placePhotos} photos show a place. The next photos show one person each, in this order: ${people.map((p) => p.name).join(", ")}.`,
    "Create a new photorealistic vertical wide shot of exactly this place with exactly these people seated in it, the whole scene visible, faces small.",
    `${people.map((p) => `${p.name} sits on the ${sideWord(p.side)} of the image`).join("; ")}. They are turned toward each other, talking.`,
    IDENTITY,
    propsLine(plan, productNames),
    momentLine,
    "Keep the place's furniture, materials and light as in its photos. No other people. No text overlays.",
    NO_PACKAGING,
    placeNotes,
    ...people.map((p) =>
      p.description.trim() ? `${p.name} notes (Vietnamese): ${p.description.trim()}` : "",
    ),
  ];
}
