/**
 * One receipt rule for every wire and bank-feed match. An application that is linked
 * to an investment never shows money received unless the investment's own receipt
 * record does. Older applications with no linked investment keep their own record.
 * Pure: no reads, no writes, never moves money.
 */
export type LinkedInvestment = { onboardingId: string; fundingStatus: string | null } | null;

export type ReceiptRoute =
  | "legacy_record"
  | "count_bank_line"
  | "already_funded"
  | "needs_harmonious_match";

export function investmentIsFunded(status: string | null | undefined): boolean {
  return status === "funded" || status === "overfunded";
}

export function receiptRoute(input: {
  investment: LinkedInvestment;
  bankTransactionId?: string | null | undefined;
  lineAlreadyCounted?: boolean | undefined;
  actorIsStaff: boolean;
}): ReceiptRoute {
  if (!input.investment) return "legacy_record";
  if (input.bankTransactionId && input.actorIsStaff && !input.lineAlreadyCounted) return "count_bank_line";
  if (investmentIsFunded(input.investment.fundingStatus)) return "already_funded";
  return "needs_harmonious_match";
}

/** Whether the older application record may show money received after this action. */
export function applicationMayShowFunded(route: ReceiptRoute, investmentFundingStatus: string | null | undefined): boolean {
  if (route === "legacy_record") return true;
  return investmentIsFunded(investmentFundingStatus);
}

/** Automatic matching: only an exact reference counts on its own; amount alone waits for a person. */
export function automaticInvestorMatch(input: {
  referenceMatched: boolean;
  hasInvestment: boolean;
  actorIsStaff: boolean;
}): "count" | "legacy_record" | "leave_for_person" {
  if (!input.referenceMatched) return "leave_for_person";
  if (!input.hasInvestment) return "legacy_record";
  return input.actorIsStaff ? "count" : "leave_for_person";
}

/** Undo match on a bank line: a counted deposit stays; otherwise every part of the match is reversed. */
export function undoMatchDecision(input: {
  lineCounted: boolean;
  hasInvestment: boolean;
  applicationClosed: boolean;
  otherFundingEvidence: boolean;
}): "refuse_counted" | "refuse_closed" | "clear_label" | "clear_and_reopen_funding" {
  if (input.lineCounted) return "refuse_counted";
  if (input.hasInvestment) return "clear_label";
  if (input.applicationClosed) return "refuse_closed";
  if (input.otherFundingEvidence) return "clear_label";
  return "clear_and_reopen_funding";
}

export const NEEDS_MATCH_NOTE =
  "Funding shows as received once Harmonious matches the bank deposit on the investment.";
