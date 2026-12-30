/** "also accepts ACH (routing ending 0614)": the same account under another method, never a mismatch. */
export function otherMethodsText(others: { method: string; maskedRouting: string | null }[] | null | undefined): string {
  if (!others?.length) return "";
  const name = (m: string) => (m === "ach" ? "ACH" : m === "wire" ? "wire" : m);
  return ` · same account also saved for ${others.map((o) => `${name(o.method)}${o.maskedRouting ? ` (routing ending ${String(o.maskedRouting).slice(-4)})` : ""}`).join(" and ")}`;
}
