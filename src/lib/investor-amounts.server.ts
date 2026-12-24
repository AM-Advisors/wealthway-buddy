/**
 * Signed, committed and received for many investments at once. Read only, and a fixed number of
 * reads for the whole list, never one per investor. Callers authorize the fund or investment first.
 */
import { investorAmounts, type InvestorAmounts } from "@/lib/investor-amounts";
import { investmentAmountCents } from "@/lib/investment-amounts";
import { recordedReceivedCents } from "@/lib/funding-status";
import { SIGNING_PHASE_LABEL } from "@/lib/investment-lifecycle";

type Row = { id: string; entry_source?: string | null; stage?: string | null; executed_snapshot?: any; funding_status?: string | null; funded_amount_cents?: number | null; accepted_amount_cents?: number | null; commitment_amount_cents?: number | null; requested_amount_cents?: number | null };

export async function investorAmountsFor(db: any, rows: Row[]): Promise<Map<string, InvestorAmounts>> {
  const out = new Map<string, InvestorAmounts>();
  if (!rows.length) return out;
  const ids = rows.map((r) => String(r.id));
  const { docStatus } = await import("@/lib/fund-tabs.server");
  const outside = await (await import("@/lib/prior-signed-documents.server")).outsideSubscriptionStates(db, ids);
  const agreement = new Map<string, number>();
  const proven = new Map<string, number>();
  const amended = new Map<string, number>();
  for (let start = 0; start < ids.length; start += 200) {
    const part = ids.slice(start, start + 200);
    const [recorded, amendments, wires] = await Promise.all([
      db.from("signed_agreement_amounts").select("onboarding_id, amount_cents, created_at").in("onboarding_id", part).order("created_at", { ascending: true }).order("id").limit(5000),
      db.from("subscription_amount_amendments").select("onboarding_id, new_amount_cents, signed_at").in("onboarding_id", part).eq("status", "signed").order("signed_at", { ascending: true }).order("id").limit(5000),
      db.from("investor_onboarding_events").select("onboarding_id, detail").in("onboarding_id", part).eq("event", "bank_transaction_matched").order("id").limit(5000),
    ]);
    if (recorded.error || amendments.error || wires.error) throw new Error("Signed and received amounts could not be loaded. Please try again.");
    // Ordered oldest first, so the latest recorded agreement amount and the latest signed amendment win.
    for (const a of (recorded.data ?? []) as any[]) agreement.set(a.onboarding_id, Number(a.amount_cents));
    for (const a of (amendments.data ?? []) as any[]) amended.set(a.onboarding_id, Number(a.new_amount_cents));
    // Only a counted bank wire proves money; earlier recorded receipts on their own do not.
    for (const w of (wires.data ?? []) as any[]) proven.set(w.onboarding_id, (proven.get(w.onboarding_id) ?? 0) + Math.max(0, Number(w.detail?.amountCents ?? 0) || 0));
  }
  for (const r of rows) {
    const docs = docStatus(r, outside.get(r.id));
    const snapshot = r.executed_snapshot?.requestedAmountCents;
    out.set(String(r.id), investorAmounts({
      signed: docs === "Signed" || docs === "Signed (outside platform)" || docs === SIGNING_PHASE_LABEL.awaiting_countersign,
      snapshotCents: snapshot != null ? Number(snapshot) : null,
      agreementCents: agreement.get(String(r.id)) ?? null,
      entrySource: r.entry_source ?? null,
      provenCents: proven.get(String(r.id)) ?? 0,
      amendedCents: amended.get(String(r.id)) ?? null,
      committedCents: investmentAmountCents(r),
      receivedCents: recordedReceivedCents(r.funding_status, Number(r.funded_amount_cents ?? 0)) ?? 0,
    }));
  }
  return out;
}
