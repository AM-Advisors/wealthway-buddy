/** How the person confirming checked an investor's payout bank details. Stored with the confirmation. */
export const PAYOUT_CONFIRM_METHODS = [
  { key: "phone_call", label: "Called the investor on a number already on file" },
  { key: "bank_document", label: "Matched a voided check or bank letter" },
  { key: "written", label: "The investor confirmed in writing" },
] as const;
export type PayoutConfirmMethod = (typeof PAYOUT_CONFIRM_METHODS)[number]["key"];

/** Why confirming cannot go ahead, in plain words, or null. */
export function payoutConfirmError(input: { method: string; note: string; actorUserId: string; investorUserId: string | null; hasPending: boolean }): string | null {
  if (input.investorUserId && input.investorUserId === input.actorUserId) return "You cannot confirm bank details on your own investment. Another manager of this fund or Harmonious needs to.";
  if (!input.hasPending) return "There are no bank details waiting to be confirmed for this investor.";
  if (!PAYOUT_CONFIRM_METHODS.some((m) => m.key === input.method)) return "Choose how you checked these bank details.";
  if (input.note.trim().length < 8) return "Add a short note on what you checked (at least 8 characters).";
  return null;
}

/** The waiting period on replaced details is lifted only by someone other than the person who entered them. */
export function payoutWaitingPeriodWaived(input: { coolingOffUntil: string | null; nowIso: string; enteredBy: string | null; confirmedBy: string }): boolean {
  if (!input.coolingOffUntil || new Date(input.coolingOffUntil).getTime() <= new Date(input.nowIso).getTime()) return false;
  return Boolean(input.enteredBy) && input.enteredBy !== input.confirmedBy;
}

/**
 * Whether a distribution line is this investment's line. The investment's own profile decides,
 * so a person with two accounts in one fund never has one account's bank details put on the other.
 * The sign-in is used only for a line that carries no profile.
 */
export function payoutLineBelongs(
  line: { investor_user_id?: string | null; investment_profile_id?: string | null },
  investment: { investorUserId: string | null; profileId: string | null },
): boolean {
  const lineProfile = line.investment_profile_id ? String(line.investment_profile_id) : null;
  if (lineProfile) return Boolean(investment.profileId) && lineProfile === investment.profileId;
  return Boolean(investment.investorUserId) && String(line.investor_user_id ?? "") === investment.investorUserId;
}
