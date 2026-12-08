import { join } from "node:path";
import type { Asset } from "../../shared/ipc";
import { productPhotoFiles } from "../../shared/product-photos";
import type { ShotPlan } from "../../shared/shot-plan";
import type { JobFrame } from "../../shared/video-job";
import { assetDir } from "../media";
import { providerMode } from "../providers";
import { askClaudeToLook, parseJsonObject, textAiMode } from "../text-ai";
import { logUsage } from "../usage";
import {
  characterPeopleProblem,
  facesWhereNoneBelong,
  NO_PROBLEM,
  type StillCheck,
  scenePeopleProblem,
} from "./still-people";

interface SeenProduct {
  name?: string;
  visible?: boolean;
  differences?: string | null;
}

interface Seen {
  people?: number;
  faces?: number;
  looks?: "frame_left" | "frame_right" | "camera";
  text?: string | null;
  packaging?: string | null;
  products?: SeenProduct[];
}

const SYSTEM = "You inspect images for a video production. Answer with one JSON object only.";

const PEOPLE = `"people": number of people visible (count faces or bodies),
 "faces": number of human faces whose eyes or mouth can be made out; hands, arms, a back or a far-away figure without a readable face do not count,
 "looks": for the main person, where their face and eyes point: "frame_left" (toward the viewer's left edge), "frame_right" (toward the viewer's right edge) or "camera",`;

const QUESTION = `Look at the image and answer:
{${PEOPLE}
 "text": any visible lettering, signs or labels, quoted; null if none. Lettering or a logo printed or embroidered on someone's clothing, at any size, is part of their costume: never report it,
 "packaging": any product packaging (box, bag, pouch, tin, carton, bottle or jar with a label) or any box, bag or label with lettering on it, in a few words; null if none}`;

export const PRODUCT_PHOTOS_TO_COMPARE = 3;

interface Compared {
  product: Asset;
  files: string[];
}

function imageLegend(compared: Compared[]): string {
  let at = 2;
  return compared
    .map(({ product, files }) => {
      const from = at;
      at += files.length;
      const range = files.length > 1 ? `Images ${from}-${at - 1} are` : `Image ${from} is`;
      return `${range} photos of the product "${product.name}".`;
    })
    .join(" ");
}

function productQuestion(compared: Compared[]): string {
  const names = compared.map(({ product }) => `"${product.name}"`).join(", ");
  return `Image 1 is a picture made for a video. ${imageLegend(compared)} The product photos may show it from several angles, open and closed, or more than once, sometimes with a hand or a person beside it for size.
Look at image 1 and answer:
{${PEOPLE}
 "text": any visible lettering, signs or labels in image 1, quoted; null if none. Never report lettering, a label or a logo printed on ${names}, nor lettering or a logo printed or embroidered on someone's clothing,
 "packaging": any product packaging in image 1 other than ${names} (box, bag, pouch, tin, carton, bottle or jar with a label) or any other box, bag or label with lettering on it, in a few words; null if none,
 "products": for each product, {"name": its name as given, "visible": whether it can be seen in image 1, "differences": how it differs from its photos in shape, label layout, lettering, pattern or logo, in a few words; null if it matches}. Ignore its size, the angle, the lighting, whether it is open or closed and anything that is being done with it}`;
}

const compared = (products: readonly Asset[]): Compared[] =>
  products.map((product) => ({
    product,
    files: productPhotoFiles(product)
      .slice(0, PRODUCT_PHOTOS_TO_COMPARE)
      .map((file) => join(assetDir(product.id), file)),
  }));

function productProblems(seen: Seen, shown: Compared[]): string[] {
  const answers = Array.isArray(seen.products) ? seen.products : [];
  return shown.flatMap(({ product }) => {
    const answer =
      answers.find((a) => a.name?.trim().toLowerCase() === product.name.trim().toLowerCase()) ??
      (shown.length === 1 ? answers[0] : undefined);
    if (!answer) return [];
    if (answer.visible === false) return [`the product "${product.name}" is missing`];
    return answer.differences
      ? [`the product "${product.name}" differs from its photos: ${answer.differences}`]
      : [];
  });
}

export const checksEnabled = () => providerMode() === "live" && textAiMode() === "claude-code";

export async function checkStill(
  frame: JobFrame,
  path: string,
  plan: ShotPlan,
  sessionId: string,
  products: readonly Asset[] = [],
): Promise<StillCheck> {
  if (!checksEnabled()) return NO_PROBLEM;
  const shown = compared(products);
  try {
    const answer = await askClaudeToLook({
      system: SYSTEM,
      prompt: shown.length ? productQuestion(shown) : QUESTION,
      imagePaths: [path, ...shown.flatMap((c) => c.files)],
      maxImageSide: 768,
      model: "sonnet",
      effort: "low",
      timeoutMs: 90_000,
    });
    await logUsage({
      provider: "claude-code",
      purpose: "video-frame-check",
      sessionId,
      notionalCostUsd: answer.notionalCostUsd,
      durationMs: answer.durationMs,
    });
    const seen = parseJsonObject<Seen>(answer.text);
    const problems: string[] = [];
    if (seen.text) problems.push(`unexpected text ${seen.text}`);
    if (frame.kind !== "character" && seen.packaging) {
      problems.push(`packaging ${seen.packaging}`);
    }
    problems.push(...productProblems(seen, shown));
    if (frame.kind === "character") {
      const people = characterPeopleProblem(frame, seen.people);
      if (people) problems.push(people);
      const seat = plan.seats.find((s) => s.characterId === frame.characterId);
      const expected = plan.seats.length < 2 ? "camera" : seat?.looks;
      if (expected && expected !== "camera" && seen.looks && seen.looks !== expected) {
        problems.push(`looks ${seen.looks}, should look ${expected}`);
      }
    } else {
      const people = scenePeopleProblem(frame, seen, plan.seats.length);
      if (people) problems.push(people);
    }
    return {
      problem: problems.length ? problems.join("; ") : null,
      facesShown: facesWhereNoneBelong(frame, seen, plan.seats.length),
    };
  } catch (error) {
    console.warn("[video] still check skipped:", (error as Error).message);
    return NO_PROBLEM;
  }
}
