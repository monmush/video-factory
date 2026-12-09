import { beingShortened, boardOrder } from "./board";
import type { Script } from "./ipc";
import { stageable } from "./staging-status";
import type { Stack } from "./versions";

export const scriptRows = (scripts: Script[], stacks: readonly Stack[], stacked: boolean) =>
  stacked ? stacks.map((stack) => stack.top) : boardOrder(scripts);

export const stagingRows = (scripts: Script[], stacks: readonly Stack[], stacked: boolean) =>
  scriptRows(scripts, stacks, stacked).filter((s) => stageable(s) || beingShortened(s));
