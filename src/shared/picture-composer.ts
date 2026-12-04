import { MAX_CHARACTER_IMAGES } from "./ipc";

export type ReferenceChoice<Outside> = { slot: string } | { outside: Outside } | null;

const isOutside = <O>(choice: ReferenceChoice<O>): choice is { outside: O } =>
  choice !== null && "outside" in choice;

export function referenceAfterAdd<O>(
  choice: ReferenceChoice<O>,
  keysBefore: readonly string[],
  added: string,
  made: boolean,
): ReferenceChoice<O> {
  if (isOutside(choice)) return made ? { slot: keysBefore[0] ?? added } : choice;
  return keysBefore.length === 0 ? { slot: added } : choice;
}

export function referenceAfterRemove<O>(
  choice: ReferenceChoice<O>,
  keysAfter: readonly string[],
  removed: string,
): ReferenceChoice<O> {
  if (isOutside(choice) || choice?.slot !== removed) return choice;
  const first = keysAfter[0];
  return first === undefined ? null : { slot: first };
}

export function referenceAfterReplace<O>(
  choice: ReferenceChoice<O>,
  from: string,
  to: string,
): ReferenceChoice<O> {
  return !isOutside(choice) && choice?.slot === from ? { slot: to } : choice;
}

export type PictureTask = "from-text" | "from-reference";

export function pictureTask(hasText: boolean, hasReference: boolean): PictureTask | null {
  if (hasReference) return "from-reference";
  return hasText ? "from-text" : null;
}

export type HoldBlock = "full" | "nothing-to-use" | null;

export function holdBlock(input: {
  pictures: number;
  hasText: boolean;
  hasReference: boolean;
  max?: number;
}): HoldBlock {
  if (input.pictures >= (input.max ?? MAX_CHARACTER_IMAGES)) return "full";
  return pictureTask(input.hasText, input.hasReference) ? null : "nothing-to-use";
}

export const warnsOfNewSubject = (input: {
  pictures: number;
  hasReference: boolean;
  max?: number;
}): boolean =>
  !input.hasReference && input.pictures > 0 && input.pictures < (input.max ?? MAX_CHARACTER_IMAGES);

export type DescribeMode = "more-detail" | "from-pictures";

export function describeMode(hasText: boolean, pictures: number): DescribeMode | null {
  if (hasText) return "more-detail";
  return pictures > 0 ? "from-pictures" : null;
}
