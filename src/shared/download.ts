interface CutMarks {
  picked?: true;
  savedAt?: string;
}

interface Pickable extends CutMarks {
  status: string;
  final?: string;
  cutRev?: number;
}

interface SavedCut {
  final?: string;
  cutRev?: number;
}

const isCut = (job: Pickable, cut: SavedCut) =>
  job.final !== undefined &&
  (job.final === cut.final || (job.cutRev !== undefined && job.cutRev === cut.cutRev));

const canPick = (job: Pickable) => job.status === "done" && Boolean(job.final);

const NOT_FINISHED = "Video chưa xong";

export const withoutCutMarks = <T extends CutMarks>(job: T): T => {
  const { picked: _, savedAt: __, ...rest } = job;
  return rest as T;
};

export const cutMarksOf = (job: CutMarks): CutMarks => ({
  ...(job.picked ? { picked: true as const } : {}),
  ...(job.savedAt ? { savedAt: job.savedAt } : {}),
});

export function withPicked<T extends Pickable>(job: T, picked: boolean): T {
  const { picked: _, ...rest } = job;
  if (!picked) return rest as T;
  if (!canPick(job)) throw new Error(NOT_FINISHED);
  return { ...rest, picked: true } as T;
}

export function withSaved<T extends Pickable>(job: T, saved: SavedCut, at: string): T {
  if (!isCut(job, saved)) return job;
  const { picked: _, ...rest } = job;
  return { ...rest, savedAt: at } as T;
}

export interface PickAnchor {
  scriptId: string;
  picked: boolean;
}

export function pickRange(
  order: readonly string[],
  target: string,
  anchor: PickAnchor | null,
  current: string,
): { scriptIds: string[]; picked: boolean } {
  const clicked = anchor && order.includes(anchor.scriptId) ? anchor : null;
  const end = order.indexOf(target);
  const found = order.indexOf(clicked?.scriptId ?? current);
  const start = found < 0 ? end : found;
  const picked = clicked?.picked ?? true;
  if (end < 0) return { scriptIds: [], picked };
  return { scriptIds: order.slice(Math.min(start, end), Math.max(start, end) + 1), picked };
}
