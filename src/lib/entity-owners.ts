/**
 * Owners of 25% or more of an investing company. Pure rules shared by the
 * investor form and the server: each owner is a real person with an email,
 * phone and percentage, and is asked to verify their own identity.
 */
export type OwnerInput = {
  firstName: string; lastName: string; email: string; phone: string;
  ownershipPercent: number | string;
  /** The signed-in investor is this owner: their own record and check are used. */
  isSelf?: boolean;
};

export const OWNER_MIN_PERCENT = 25;
export const OWNER_RESEND_DAILY_LIMIT = 3;
const PERSONAL_TYPES = new Set(["individual", "joint", "ira", "trust"]);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Companies and other entities list their owners; people, joint accounts, IRAs and trusts do not. */
export function ownersApply(profileType: unknown): boolean {
  return typeof profileType === "string" && profileType.length > 0 && !PERSONAL_TYPES.has(profileType);
}

export function ownerPercent(v: number | string | null | undefined): number | null {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/%/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

const digits = (v: string) => v.replace(/\D/g, "");

/** What one owner row still needs, in plain words. Empty when complete. */
export function ownerRowProblems(row: OwnerInput): string[] {
  const out: string[] = [];
  if (!row.isSelf) {
    if (!row.firstName.trim()) out.push("first name");
    if (!row.lastName.trim()) out.push("last name");
    if (!EMAIL.test(row.email.trim())) out.push("a valid email");
    if (digits(row.phone).length < 7) out.push("phone number");
  }
  const pct = ownerPercent(row.ownershipPercent);
  if (pct == null) out.push("ownership percentage");
  else if (pct < OWNER_MIN_PERCENT || pct > 100) out.push(`a percentage from ${OWNER_MIN_PERCENT} to 100`);
  return out;
}

/**
 * Returns the first problem in plain words, or null when the list can be saved.
 * `alreadyListedPercent` is what owners saved earlier add up to.
 */
export function validateOwners(rows: OwnerInput[], noneOver25: boolean, alreadyListedPercent = 0): string | null {
  if (noneOver25) return rows.length ? "Remove the owners listed, or untick \"No one owns 25% or more\"." : null;
  if (!rows.length) return "Add each person who owns 25% or more, or tick \"No one owns 25% or more\".";
  for (const [i, row] of rows.entries()) {
    const problems = ownerRowProblems(row);
    if (problems.length) {
      const who = row.isSelf ? "Your own row" : [row.firstName, row.lastName].join(" ").trim() || `Owner ${i + 1}`;
      return `${who} still needs: ${problems.join(", ")}.`;
    }
  }
  if (rows.filter((r) => r.isSelf).length > 1) return "You can only list yourself once.";
  const emails = rows.filter((r) => !r.isSelf).map((r) => r.email.trim().toLowerCase());
  if (new Set(emails).size !== emails.length) return "Two owners have the same email. Each owner needs their own.";
  const total = alreadyListedPercent + rows.reduce((s, r) => s + (ownerPercent(r.ownershipPercent) ?? 0), 0);
  if (total > 100.0001) return "The owners add up to more than 100%. Check the percentages.";
  return null;
}

export type OwnerStatus = "verified" | "sent" | "not_sent" | "needs_attention";

/** Status the investor sees for one owner. Never claims a check that was not recorded. */
export function ownerStatus(input: { kycStatus?: string | null; relationshipStatus?: string | null; requestSent: boolean }): OwnerStatus {
  if (input.relationshipStatus === "approved" || input.kycStatus === "approved") return "verified";
  if (input.kycStatus === "declined") return "needs_attention";
  return input.requestSent ? "sent" : "not_sent";
}

export const OWNER_STATUS_LABEL: Record<OwnerStatus, string> = {
  verified: "Verified",
  sent: "Identity check sent",
  not_sent: "Identity check not sent yet",
  needs_attention: "Harmonious will follow up",
};
