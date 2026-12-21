/**
 * A deposit recorded by hand and the same deposit later arriving on a bank
 * statement or feed must count once. Pure: picks the earlier hand-recorded
 * receipt (same investment, exact same amount) that no bank match has
 * confirmed yet, so the bank match confirms it instead of adding it again.
 */
export type ManualReceiptEvent = { id: string; amountCents: number };
export type BankMatchEvent = { confirmsManualReceiptId: string | null };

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
export type AdditionalDepositReview = { receiptKey: string; currentCents: number; depositCents: number; historicalCents: number; totalCents: number };
export function additionalDepositReview(receipts: (ManualReceiptEvent & { source: string | null })[], matches: BankMatchEvent[], currentCents: number, depositCents: number): AdditionalDepositReview | null {
  if (manualReceiptToConfirm(receipts, matches, depositCents)) return null;
  const confirmed = new Set(matches.map((m) => m.confirmsManualReceiptId).filter(Boolean));
  const historical = receipts.filter((r) => r.source === "wix_import" && r.amountCents > 0 && !confirmed.has(r.id));
  if (!historical.length) return null;
  return { receiptKey: JSON.stringify(historical.map((r) => [r.id, r.amountCents]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))), currentCents, depositCents, historicalCents: historical.reduce((sum, r) => sum + r.amountCents, 0), totalCents: currentCents + depositCents };
}
export function additionalDepositConfirmed(review: AdditionalDepositReview, confirmation?: { receiptKey: string; currentCents: number; depositCents: number } | null): boolean {
  return Boolean(confirmation && confirmation.receiptKey === review.receiptKey && confirmation.currentCents === review.currentCents && confirmation.depositCents === review.depositCents);
}
