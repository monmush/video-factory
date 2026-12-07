export class MovedOn extends Error {
  constructor() {
    super("Changed while being prepared");
  }
}

const TRIES = 5;

export async function onLatest<T, R>(read: () => T, attempt: (seen: T) => Promise<R>): Promise<R> {
  for (let tried = 1; ; tried++) {
    try {
      return await attempt(read());
    } catch (error) {
      if (!(error instanceof MovedOn) || tried >= TRIES) throw error;
    }
  }
}

export const unchangedSince =
  <T>(seen: T, free: (current: T) => boolean) =>
  (current: T): boolean => {
    if (current !== seen) throw new MovedOn();
    return free(current);
  };
