export const STOPPED_WHILE_WAITING = "Người dùng đã dừng trước khi việc này bắt đầu.";

export function oneAtATime() {
  const tails = new Map<string, Promise<void>>();
  return async <T>(key: string, work: () => Promise<T>, stopped?: Promise<void>): Promise<T> => {
    let halted = false;
    void stopped?.then(() => {
      halted = true;
    });
    const before = tails.get(key) ?? Promise.resolve();
    let release = () => {};
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = before.then(() => mine);
    tails.set(key, tail);
    try {
      await (stopped ? Promise.race([before, stopped]) : before);
      if (halted) throw new Error(STOPPED_WHILE_WAITING);
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}
