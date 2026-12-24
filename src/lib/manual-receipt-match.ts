/**
 * A deposit recorded by hand and the same deposit later arriving on a bank
 * statement or feed must count once. Pure: picks the earlier hand-recorded
 * receipt (same investment, exact same amount) that no bank match has
 * confirmed yet, so the bank match confirms it instead of adding it again.
 */
export type ManualReceiptEvent = { id: string; amountCents: number };
/** coversHistoricalCents: this wire was reviewed as part of money already recorded from the earlier import, so it added nothing. */
export type BankMatchEvent = { confirmsManualReceiptId: string | null; coversHistoricalCents?: number | null };

export function manualReceiptToConfirm(
  manualReceipts: ManualReceiptEvent[],
  bankMatches: BankMatchEvent[],
  depositCents: number,
): string | null {
  const confirmed = new Set(bankMatches.map((m) => m.confirmsManualReceiptId).filter((x): x is string => Boolean(x)));
  const hit = manualReceipts.find((r) => !confirmed.has(r.id) && r.amountCents === depositCents);
  return hit?.id ?? null;
}

/** Cumulative imported totals cannot be assumed to represent one new deposit. */
export function unmatchedImportedReceipt(
  receipts: (ManualReceiptEvent & { source: string | null })[], matches: BankMatchEvent[],
): boolean {
  const confirmed = new Set(matches.map((m) => m.confirmsManualReceiptId).filter(Boolean));
  return receipts.some((r) => r.source === "wix_import" && r.amountCents > 0 && !confirmed.has(r.id));
}

/** Exact state reviewed by staff; changes to any receipt or received total require a new confirmation. */
export type AdditionalDepositReview = { receiptKey: string; currentCents: number; depositCents: number; historicalCents: number; totalCents: number; /** Earlier imported money no reviewed wire accounts for yet. */ uncoveredCents: number };
/** Earlier imported money that reviewed wires already account for. */
export const coveredHistoricalCents = (matches: BankMatchEvent[]) => matches.reduce((sum, m) => sum + Math.max(0, Number(m.coversHistoricalCents ?? 0)), 0);
export function additionalDepositReview(receipts: (ManualReceiptEvent & { source: string | null })[], matches: BankMatchEvent[], currentCents: number, depositCents: number): AdditionalDepositReview | null {
  if (manualReceiptToConfirm(receipts, matches, depositCents)) return null;
  const confirmed = new Set(matches.map((m) => m.confirmsManualReceiptId).filter(Boolean));
  const historical = receipts.filter((r) => r.source === "wix_import" && r.amountCents > 0 && !confirmed.has(r.id));
  if (!historical.length) return null;
  const historicalTotal = historical.reduce((sum, r) => sum + r.amountCents, 0);
  // Once reviewed wires account for all the earlier imported money, later wires are ordinary new deposits.
  const uncoveredCents = historicalTotal - coveredHistoricalCents(matches);
  if (uncoveredCents <= 0) return null;
  return { uncoveredCents, receiptKey: JSON.stringify(historical.map((r) => [r.id, r.amountCents]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))), currentCents, depositCents, historicalCents: historical.reduce((sum, r) => sum + r.amountCents, 0), totalCents: currentCents + depositCents };
}
export function additionalDepositConfirmed(review: AdditionalDepositReview, confirmation?: { receiptKey: string; currentCents: number; depositCents: number } | null): boolean {
  return Boolean(confirmation && confirmation.receiptKey === review.receiptKey && confirmation.currentCents === review.currentCents && confirmation.depositCents === review.depositCents);
}

/** A wire may be recorded as part of earlier imported money only while that money is not yet accounted for by other reviewed wires. */
export function mayCoverEarlierReceipt(review: AdditionalDepositReview): boolean {
  return review.depositCents > 0 && review.depositCents <= review.uncoveredCents;
}
