/**
 * What an investor still needs to provide before an approved distribution can be paid.
 * Pure and investor-safe: compliance holds and screening outcomes are never items here,
 * and nothing in this file approves, verifies or pays anything.
 */
export type InfoEvidence = "clear" | "blocked" | "expired" | "missing" | "unknown";

export const IDENTITY_RECHECK_WINDOW_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_CLEAR_STATUSES = new Set(["approved", "cleared", "clear", "passed", "verified"]);

/** A recorded person-level clear is reusable for 120 days, with no guessed timestamp. */
export function identityClearedRecently(status: unknown, clearedAt: unknown, now = new Date()): boolean {
  if (!RECENT_CLEAR_STATUSES.has(String(status ?? "").trim().toLowerCase()) || !clearedAt) return false;
  const clearedTime = new Date(String(clearedAt)).getTime();
  if (!Number.isFinite(clearedTime)) return false;
  const age = now.getTime() - clearedTime;
  return age >= 0 && age <= IDENTITY_RECHECK_WINDOW_DAYS * DAY_MS;
}

/** Missing investment evidence may use a recent person clear; explicit adverse evidence wins. */
export function identityEvidenceWithRecentClear(
  current: InfoEvidence,
  personStatus: unknown,
  personClearedAt: unknown,
  now = new Date(),
): InfoEvidence {
  if (current === "clear" || current === "blocked" || current === "expired") return current;
  return identityClearedRecently(personStatus, personClearedAt, now) ? "clear" : current;
}

const RECORDED_AML_BLOCKED_STATUSES = new Set(["rejected", "failed", "blocked", "declined", "hit", "confirmed_match"]);

/**
 * A person's approved, dated AML screening is authoritative when the investment
 * has no separate AML result. An adverse recorded result still blocks; an
 * undated approval never becomes a pass.
 */
export function recordedAmlEvidence(
  current: InfoEvidence,
  personStatus: unknown,
  personScreenedAt: unknown,
): InfoEvidence {
  if (current === "blocked" || current === "expired") return current;
  const status = String(personStatus ?? "").trim().toLowerCase();
  if (RECORDED_AML_BLOCKED_STATUSES.has(status)) return "blocked";
  if (current === "clear") return current;
  if (status === "expired") return "expired";
  if (!RECENT_CLEAR_STATUSES.has(status) || !personScreenedAt) return current;
  const screenedTime = new Date(String(personScreenedAt)).getTime();
  return Number.isFinite(screenedTime) && screenedTime <= Date.now() ? "clear" : current;
}

export interface LoginIdentityCheck { status?: unknown; decided_at?: unknown; created_at?: unknown }

const UNDECIDED_LOGIN_STATUSES = new Set(["", "not_started", "pending", "in_progress", "started"]);

/**
 * The person's login identity check is their one identity check, so an approved one counts here too.
 * Only the newest check with a result is read (pass newest first): a later declined, expired or
 * in-review check is never skipped to reach an older approval. Same 120 day window, adverse evidence wins.
 */
export function identityEvidenceWithLoginCheck(current: InfoEvidence, checks: LoginIdentityCheck[], now = new Date()): InfoEvidence {
  if (current === "clear" || current === "blocked" || current === "expired") return current;
  const decided = checks.find((c) => !UNDECIDED_LOGIN_STATUSES.has(String(c.status ?? "").trim().toLowerCase()));
  if (!decided) return current;
  return identityClearedRecently(decided.status, decided.decided_at ?? decided.created_at, now) ? "clear" : current;
}

export type InfoItemKey = "account" | "bank_details" | "payout_confirmation" | "tax_form" | "tax_form_renewal" | "identity_check";

export interface InfoFacts {
  /** "cash", "shares" or a mix. Share-only lines need no bank account. */
  kind: string;
  netCents: number;
  hasAccount: boolean;
  /** The line already carries an independently verified destination. */
  destinationVerified: boolean;
  /** The investor has an approved payout account on file for this fund. */
  approvedAccountOnFile: boolean;
  /** Details were submitted and are still going through their safety checks. */
  accountInReview: boolean;
  confirmationRequired: boolean;
  confirmedAt: string | null;
  /** The investor can still confirm on their own (the distribution is not finally approved). */
  confirmationOpen: boolean;
  taxDocument: InfoEvidence;
  /** An uploaded form is with Harmonious for review; do not ask the investor for another. */
  taxDocumentReviewPending?: boolean;
  identity: InfoEvidence;
}

export interface InfoItem {
  key: InfoItemKey;
  /** Plain wording for the investor's email and checklist. */
  label: string;
  /** Short wording for the fund team's status list. */
  short: string;
}

const ITEMS: Record<InfoItemKey, Omit<InfoItem, "key">> = {
  account: { label: "Set up your account with your personal link", short: "Account setup" },
  bank_details: { label: "Add the bank account you want paid", short: "Bank account" },
  payout_confirmation: { label: "Confirm your payout details for this distribution", short: "Payout confirmation" },
  tax_form: { label: "Provide your tax form (W-9 or W-8)", short: "Tax form" },
  tax_form_renewal: { label: "Renew your tax form (W-9 or W-8), the one on file has expired", short: "Tax form renewal" },
  identity_check: { label: "Complete your identity check", short: "Identity check" },
};

const item = (key: InfoItemKey): InfoItem => ({ key, ...ITEMS[key] });

/**
 * Only things the investor can act on. A "blocked" result is a matter for Harmonious
 * review, so it is never turned into a request to the investor.
 */
export function missingInfoItems(f: InfoFacts): InfoItem[] {
  const out: InfoItem[] = [];
  if (!f.hasAccount) out.push(item("account"));
  const needsCash = f.kind !== "shares" && f.netCents > 0;
  if (needsCash && !f.destinationVerified && !f.approvedAccountOnFile && !f.accountInReview) out.push(item("bank_details"));
  if (f.hasAccount && f.confirmationRequired && !f.confirmedAt && f.confirmationOpen) out.push(item("payout_confirmation"));
  if (!f.taxDocumentReviewPending) {
    if (f.taxDocument === "missing" || f.taxDocument === "unknown") out.push(item("tax_form"));
    else if (f.taxDocument === "expired") out.push(item("tax_form_renewal"));
  }
  if (f.identity === "unknown" || f.identity === "missing" || f.identity === "expired") out.push(item("identity_check"));
  return out;
}

/**
 * The sign-in a distribution line should be read with. The line's own saved
 * sign-in wins; a line recorded before the investor had one takes the sign-in
 * of its investment, and only when that investment has exactly one.
 */
export function currentLineLogin(
  line: { investor_user_id?: string | null; investment_profile_id?: string | null },
  investments: ReadonlyArray<{ investor_user_id?: string | null; investment_profile_id?: string | null }>,
): string | null {
  if (line.investor_user_id) return String(line.investor_user_id);
  if (!line.investment_profile_id) return null;
  const logins = new Set(investments
    .filter((o) => o.investor_user_id && String(o.investment_profile_id ?? "") === String(line.investment_profile_id))
    .map((o) => String(o.investor_user_id)));
  return logins.size === 1 ? [...logins][0]! : null;
}

export type InfoRequestOutcome = "sent" | "not_sent" | "opted_out" | "no_email";

export function outcomeLabel(outcome: string | null | undefined): string {
  if (outcome === "sent") return "Email sent";
  if (outcome === "opted_out") return "Investor opted out of emails";
  if (outcome === "no_email") return "No email address on file";
  if (outcome === "not_sent") return "Email could not be sent";
  return "Not requested yet";
}

/** One request per investor per day, whoever sends it. */
export function resendProblem(lastSentAt: string | null | undefined, now = new Date()): string | null {
  if (!lastSentAt) return null;
  return lastSentAt.slice(0, 10) === now.toISOString().slice(0, 10) ? "This investor was already emailed today. You can send again tomorrow." : null;
}

/** Distributions an information request may go out for: manager approved and not finished. */
export function requestOpen(batch: { managerApproved: boolean; status: string }): boolean {
  return batch.managerApproved && ["manager_approval", "approved", "executing"].includes(batch.status);
}

export function countLabel(count: number): string {
  if (count === 0) return "Every investor has provided what this distribution needs.";
  return count === 1 ? "1 investor still needs to provide information" : `${count} investors still need to provide information`;
}
