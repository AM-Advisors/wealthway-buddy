// Pure: does a bank deposit description name this investor? Used only to suggest a wire; a person still confirms the match.
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 2);
const STOP = new Set(["llc", "lp", "inc", "trust", "the", "and", "of", "living", "family", "revocable", "co", "corp", "ltd"]);

export function depositNamesInvestor(description: string, names: (string | null | undefined)[]): boolean {
  const desc = new Set(words(description));
  return names.some((n) => {
    const w = words(String(n ?? "")).filter((x) => !STOP.has(x));
    return w.length >= 2 ? w.every((x) => desc.has(x)) : w.length === 1 && w[0]!.length >= 5 && desc.has(w[0]!);
  });
}
