export interface Findable {
  id: string;
  name: string;
  handle?: string;
}

export interface LookupWords {
  notFound: (ref: string) => string;
  several: (ref: string, candidates: string) => string;
  line: (record: Findable) => string;
}

const key = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function matches<T extends Findable>(records: readonly T[], ref: string): T[] {
  const wanted = ref.trim();
  const byId = records.filter((r) => r.id === wanted);
  if (byId.length) return byId;
  if (wanted.startsWith("@")) {
    const handle = key(wanted.slice(1));
    return records.filter((r) => r.handle !== undefined && key(r.handle) === handle);
  }
  const plain = key(wanted);
  return records.filter(
    (r) => key(r.name) === plain || (r.handle !== undefined && key(r.handle) === plain),
  );
}

export function findOne<T extends Findable>(
  records: readonly T[],
  ref: string,
  words: LookupWords,
): T {
  const found = matches(records, ref);
  const [only] = found;
  if (found.length === 1 && only) return only;
  if (!found.length) throw new Error(words.notFound(ref));
  throw new Error(words.several(ref, found.map(words.line).join("; ")));
}

export const SERIES_WORDS: LookupWords = {
  notFound: (ref) => `Không có series "${ref}". Dùng list_series để xem các series.`,
  several: (ref, list) => `Có nhiều series khớp "${ref}": ${list}. Dùng id của series cần dùng.`,
  line: (s) => `${s.name} (id ${s.id})`,
};
