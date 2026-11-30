/** Neutral display labels only; retained source metadata and PDF bytes stay unchanged. */
export function priorDocumentTitle(title: string): string {
  return title.replace(/\s*\(signed in Wix\)/gi, "").trim();
}

export function priorDocumentNote(note: string | null): string | null {
  return note && /^Copied from Wix \([^)]+\)$/.test(note)
    ? "Signed copy imported from an external source."
    : note;
}