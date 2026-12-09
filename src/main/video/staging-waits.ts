export interface StagingAsk {
  again: boolean;
  outside: boolean;
}

export const joinAsks = (earlier: StagingAsk | undefined, later: StagingAsk): StagingAsk => ({
  again: (earlier?.again ?? false) || later.again,
  outside: (earlier?.outside ?? true) && later.outside,
});

export function groupAsks(asked: Iterable<[string, StagingAsk]>): {
  ids: string[];
  ask: StagingAsk;
}[] {
  const groups = new Map<string, { ids: string[]; ask: StagingAsk }>();
  for (const [id, ask] of asked) {
    const key = `${ask.again}|${ask.outside}`;
    const group = groups.get(key) ?? { ids: [], ask };
    group.ids.push(id);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class StagingWaits {
  private readonly waiting = new Map<string, StagingAsk>();

  ask(key: string, ask: StagingAsk) {
    this.waiting.set(key, joinAsks(this.waiting.get(key), ask));
  }

  has(key: string): boolean {
    return this.waiting.has(key);
  }

  take(key: string): StagingAsk | null {
    const ask = this.waiting.get(key) ?? null;
    this.waiting.delete(key);
    return ask;
  }
}
