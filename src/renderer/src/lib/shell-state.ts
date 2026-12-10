import { useCallback, useState } from "react";

const storedKey = (key: string) => `hyan:${key}`;

export const seriesTabKey = (seriesId: string) => `series-tab:${seriesId}`;
export const archivedOpenKey = (seriesId: string) => `archived-open:${seriesId}`;

export function forgetSeriesChoices(seriesId: string) {
  try {
    localStorage.removeItem(storedKey(seriesTabKey(seriesId)));
    localStorage.removeItem(storedKey(archivedOpenKey(seriesId)));
  } catch {}
}

export function usePersistentToggle(key: string, initial: boolean) {
  const storageKey = storedKey(key);
  const [value, setValue] = useState(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      return stored === null ? initial : stored === "1";
    } catch {
      return initial;
    }
  });
  const toggle = useCallback(() => {
    setValue((current) => {
      try {
        localStorage.setItem(storageKey, current ? "0" : "1");
      } catch {}
      return !current;
    });
  }, [storageKey]);
  const set = useCallback(
    (next: boolean) => {
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {}
      setValue(next);
    },
    [storageKey],
  );
  return [value, toggle, set] as const;
}

export function usePersistentNumber(key: string, initial: number) {
  const storageKey = storedKey(key);
  const [value, setValue] = useState(() => {
    try {
      const stored = Number(localStorage.getItem(storageKey));
      return Number.isFinite(stored) && stored > 0 ? stored : initial;
    } catch {
      return initial;
    }
  });
  const save = useCallback(
    (next: number) => {
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {}
    },
    [storageKey],
  );
  return [value, setValue, save] as const;
}

export function usePersistentChoice<T extends string>(
  key: string,
  choices: readonly T[],
  initial: T,
) {
  const storageKey = storedKey(key);
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      return choices.find((choice) => choice === stored) ?? initial;
    } catch {
      return initial;
    }
  });
  const choose = useCallback(
    (next: T) => {
      try {
        localStorage.setItem(storageKey, next);
      } catch {}
      setValue(next);
    },
    [storageKey],
  );
  return [value, choose] as const;
}
