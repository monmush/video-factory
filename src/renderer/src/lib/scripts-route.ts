export interface ScriptsSearch {
  script?: string;
}

export function scriptsSearch(search: Record<string, unknown>): ScriptsSearch {
  return typeof search.script === "string" && search.script ? { script: search.script } : {};
}
