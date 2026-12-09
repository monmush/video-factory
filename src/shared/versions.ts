import { boardOrder } from "./board";
import type { Script } from "./ipc";
import type { StagingStatus } from "./staging-status";

export const versionRoot = (s: Pick<Script, "id" | "versionOf">) => s.versionOf ?? s.id;

const chainOf = (scripts: Script[], script: Pick<Script, "id" | "versionOf">) => {
  const root = versionRoot(script);
  return scripts.filter((s) => versionRoot(s) === root);
};

export function copyScript(
  scripts: Script[],
  source: Script,
  fields: { id: string; now: string },
): { copy: Script; index: number } {
  const live = chainOf(scripts, source).filter((s) => !s.deletedAt);
  const version = Math.max(1, ...live.map((s) => s.version ?? 1)) + 1;
  const last = live.at(-1) ?? source;
  const { number: _, ...unnumbered } = structuredClone(source);
  const copy: Script = {
    ...unnumbered,
    id: fields.id,
    status: "ready",
    brief: {
      kind: "copy",
      sourceId: source.id,
      ...(source.brief.targetSec ? { targetSec: source.brief.targetSec } : {}),
    },
    versionOf: versionRoot(source),
    version,
    mark: "new",
    deletedAt: null,
    createdAt: fields.now,
    updatedAt: fields.now,
  };
  return { copy, index: scripts.indexOf(last) + 1 };
}

export function appendVersion(
  scripts: Script[],
  source: Script,
  fields: { id: string; now: string },
): Script {
  const { copy } = copyScript(scripts, source, fields);
  scripts.push(copy);
  return copy;
}

export interface VersionPick {
  scriptId: string;
  pickedAt: string;
}

export type VersionPicks = Readonly<Record<string, VersionPick>>;

export interface Stack {
  root: string;
  top: Script;
  members: Script[];
}

const parentOf = (s: Script): string | undefined =>
  s.versionOf ??
  (s.brief.kind === "variant" || s.brief.kind === "copy" ? s.brief.sourceId : undefined);

function familyRoot(start: Script, byId: ReadonlyMap<string, Script>): string {
  const path: string[] = [];
  let id = start.id;
  let current: Script | undefined = start;
  while (current) {
    const seen = path.indexOf(id);
    if (seen >= 0) return [...path.slice(seen)].sort()[0] ?? id;
    path.push(id);
    const parent = parentOf(current);
    if (!parent) return id;
    id = parent;
    current = byId.get(parent);
  }
  return id;
}

const newestOf = (members: Script[]): Script | undefined =>
  members.reduce<Script | undefined>(
    (newest, s) => (!newest || s.createdAt > newest.createdAt ? s : newest),
    undefined,
  );

function topOf(members: Script[], pick: VersionPick | undefined): Script | undefined {
  const picked = pick && members.find((s) => s.id === pick.scriptId);
  const newerThanPick = pick && members.some((s) => s.createdAt > pick.pickedAt);
  return picked && !newerThanPick ? picked : newestOf(members);
}

export function stacksOf(scripts: Script[], picks: VersionPicks): Stack[] {
  const byId = new Map(scripts.map((s) => [s.id, s]));
  const families = new Map<string, Script[]>();
  for (const s of boardOrder(scripts)) {
    const root = familyRoot(s, byId);
    families.set(root, [...(families.get(root) ?? []), s]);
  }
  return [...families].flatMap(([root, members]) => {
    const top = topOf(members, picks[root]);
    return top ? [{ root, top, members }] : [];
  });
}

export const underIds = (stacks: readonly Stack[]): string[] =>
  stacks.flatMap((stack) => stack.members.filter((s) => s !== stack.top).map((s) => s.id));

export const stackOf = (stacks: readonly Stack[], scriptId: string): Stack | undefined =>
  stacks.find((stack) => stack.members.some((s) => s.id === scriptId));

export const leftOutVersion = (
  hidden: ReadonlySet<string>,
  scriptId: string,
  status: StagingStatus,
  committed: readonly string[],
) => hidden.has(scriptId) && status === "none" && !committed.includes(scriptId);

export const shownOrder = (scripts: Script[], stacks: readonly Stack[], stacked: boolean) =>
  stacked
    ? stacks.flatMap((stack) => [stack.top, ...stack.members.filter((s) => s !== stack.top)])
    : boardOrder(scripts);
