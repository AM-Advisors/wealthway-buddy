/** Up to two initials for an investor's avatar; falls back to "?" when no name is on file. */
export function initialsOf(name: string | null | undefined): string {
  const words = String(name ?? "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1] ?? "") : "";
  return (first.charAt(0) + last.charAt(0)).toUpperCase();
}

/** Whole-number percent of finished steps, clamped to 0..100; 0 when nothing is counted. */
export function stepPercent(done: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}
