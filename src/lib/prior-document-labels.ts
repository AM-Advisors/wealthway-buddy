/** Neutral display labels only; retained source metadata and PDF bytes stay unchanged. */
export function priorDocumentTitle(title: string): string {
  const t = title.replace(/\s*\(signed in Wix\)/gi, "").trim();
  return t === "Tax form (W-9 / W-8)" ? "Signed W-9 or W-8" : t;
}

/** Import source notes (used only to avoid duplicate copies) are never shown. */
export function priorDocumentNote(note: string | null): string | null {
  return note && /^Copied (tax form )?from Wix \([^)]+\)$/.test(note) ? null : note;
}
