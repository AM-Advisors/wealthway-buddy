/**
 * What picking an investor on a Bank activity line does. Pure rule; the
 * money itself is still counted only by the canonical receipt path.
 */
export type InvestorPickAction = "tag_only" | "count" | "already_counted" | "refuse_counted_elsewhere";

export function investorPickAction(input: {
  /** Harmonious staff, or a manager listed on this exact fund, may count money toward an investor. */
  canCount: boolean;
  /** Incoming deposit; payments out never count toward funding. */
  incoming: boolean;
  pickedOnboardingId: string | null;
  /** The investment this bank line already counts toward, if any. */
  countedOnboardingId: string | null;
}): InvestorPickAction {
  if (input.countedOnboardingId) {
    return input.pickedOnboardingId === input.countedOnboardingId ? "already_counted" : "refuse_counted_elsewhere";
  }
  if (!input.pickedOnboardingId || !input.incoming || !input.canCount) return "tag_only";
  return "count";
}

/** Who may count a deposit toward funding on one fund: Harmonious, or a manager listed on that exact fund. Never a client member or team entry. */
export function mayCountFunding(input: { staff: boolean; listedManagerOfFund: boolean }): boolean {
  return input.staff || input.listedManagerOfFund;
}

/** What the team sees beside an investor on a deposit, on Bank activity and Statement review alike. */
export type WireFundingStatus = "counted" | "waiting_for_apply" | "needs_review";
export type WireReviewReason = "earlier_receipt" | "needs_authorized_person" | "not_counted";

export function wireFundingStatus(input: {
  incoming: boolean;
  /** The investor labelled on the line, if any. */
  investorId: string | null;
  /** The investment this deposit already counts toward, if any. */
  countedOnboardingId: string | null;
  /** True when one bank wire is allocated across several investor receipts. */
  counted?: boolean;
  /** False while a statement line has not been applied to Bank activity yet. */
  inBankActivity: boolean;
  /** The labelled investment holds earlier imported money no reviewed wire accounts for. */
  earlierImportedReceipt?: boolean;
  /** Whether this viewer may count money on this fund. */
  canCount?: boolean;
}): { status: WireFundingStatus; reason: WireReviewReason | null } | null {
  if (input.countedOnboardingId || input.counted) return { status: "counted", reason: null };
  if (!input.investorId || !input.incoming) return null;
  if (!input.inBankActivity) return { status: "waiting_for_apply", reason: null };
  if (input.earlierImportedReceipt) return { status: "needs_review", reason: "earlier_receipt" };
  if (input.canCount === false) return { status: "needs_review", reason: "needs_authorized_person" };
  return { status: "needs_review", reason: "not_counted" };
}

export const WIRE_STATUS_LABEL: Record<WireFundingStatus, string> = {
  counted: "Counted toward funding",
  waiting_for_apply: "Waiting for the statement to be applied",
  needs_review: "Needs review",
};

export const WIRE_REVIEW_REASON: Record<WireReviewReason, string> = {
  earlier_receipt: "This investor's money was already recorded during migration. Review this wire so it is not counted twice.",
  needs_authorized_person: "Harmonious or this fund's manager reviews this wire before it counts.",
  not_counted: "This wire has an investor but does not count toward their funding yet.",
};

/** Matched investor deposits on a statement that count only once the statement is applied. */
export function waitingStatementDeposits(lines: { direction: string; amount_cents: number | string; matched_onboarding_id?: string | null; applied_tx_id?: string | null; skip?: boolean | null; activity?: { state: string } | null }[]) {
  const waiting = lines.filter((l) => l.direction === "in" && l.matched_onboarding_id && !l.applied_tx_id && !l.skip);
  return { count: waiting.length, totalCents: waiting.reduce((sum, l) => sum + Math.abs(Number(l.amount_cents)), 0) };
}
