import { wixReceiptPlan } from "./wix-receipt-model";

export async function syncWixReceipt(db: any, userId: string, input: {
  onboardingId: string; offeringId: string; wixFundId: string; wixId: string; receivedCents: number;
}) {
  const { data: row, error } = await db.from("investor_onboardings")
    .select("id, offering_id, stage, funding_status, funded_amount_cents, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, removed_at")
    .eq("id", input.onboardingId).eq("offering_id", input.offeringId).maybeSingle();
  if (error || !row || row.removed_at || ["declined", "cancelled"].includes(row.stage)) throw new Error("This investment is unavailable for receipt sync.");
  const currentCents = Number(row.funded_amount_cents ?? 0);
  const expectedCents = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  const plan = wixReceiptPlan({ receivedCents: input.receivedCents, currentCents, expectedCents, stage: row.stage, fundingStatus: row.funding_status });
  const { data: receipt, error: receiptError } = await db.rpc("apply_wix_historical_receipt", {
    _actor: userId, _onboarding: input.onboardingId, _offering: input.offeringId,
    _wix_fund: input.wixFundId, _wix_id: input.wixId, _source_total: input.receivedCents,
    _before: currentCents, _expected: expectedCents, _funding_status: plan.fundingStatus, _stage: plan.stage,
  });
  if (receiptError || !receipt) throw new Error("Received amounts could not be synced. Refresh and retry; changed source amounts or funding issues need review.");
  // Re-run on retries too: a saved receipt must not leave stale checklist projections.
  await (await import("./investor-onboarding.server")).completeRecordedReceipt(userId, input.onboardingId);
  return { receivedAmountCents: Number(receipt.fundedAmountCents), receivedAppliedCents: Number(receipt.appliedCents), receivedFundingStatus: String(receipt.fundingStatus) };
}