let asked: string | null = null;

export function askVideoReveal(scriptId: string) {
  asked = scriptId;
}

export function takeVideoReveal(): string | null {
  const scriptId = asked;
  asked = null;
  return scriptId;
}
