/**
 * Who may open an investor's full payout bank instructions, and how the saved
 * versions are laid out for comparison. Pure rules, shared by the server and tests.
 */
export type BankViewRole = "harmonious" | "manager" | "investor" | "unknown";

/** Harmonious and the manager of that exact fund only. Investors use their own bank details screen. */
export function bankViewAllowed(role: BankViewRole): boolean {
  return role === "harmonious" || role === "manager";
}

const CURRENT = ["approved", "active", "pending_verification", "pending_review", "draft"];

/** Entries still in use come first, newest first; replaced or removed ones follow as history. */
export function splitBankVersions<T extends { status: string; version: number; createdAt: string }>(rows: readonly T[]): { current: T[]; earlier: T[] } {
  const sorted = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version);
  return {
    current: sorted.filter((r) => CURRENT.includes(r.status)),
    earlier: sorted.filter((r) => !CURRENT.includes(r.status)),
  };
}

export function bankStatusLabel(status: string, verification: string): string {
  if (status === "approved" || status === "active") return verification === "verified" ? "Confirmed" : "Approved";
  if (status === "pending_verification" || status === "pending_review" || status === "draft") return "Waiting to be confirmed";
  if (status === "superseded") return "Replaced by a newer entry";
  if (status === "revoked") return "Removed";
  return status.replaceAll("_", " ");
}

export function enteredByLabel(role: string | null | undefined, isOwner: boolean): string {
  if (isOwner || role === "investor") return "Investor, from their own login";
  if (role === "manager") return "Fund manager";
  if (role === "harmonious") return "Harmonious";
  return "Not recorded";
}
