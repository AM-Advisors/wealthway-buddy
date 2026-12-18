/** Staff-only, read-only: gathers the records the funding mismatch report compares. Writes nothing. */
import { buildFundingMismatches, type MismatchRow } from "@/lib/funding-mismatch-model";

async function all(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error("The funding check couldn't read every record. Try again.");
    const rows = (data ?? []) as any[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function fundingMismatchReport(userId: string): Promise<{ checkedAt: string; rows: MismatchRow[] }> {
  const engine = await import("@/lib/investor-onboarding.server");
  await engine.assertStaff(userId);
  const db = (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

  const [applications, investments, bankLines, countedEvents, posted, wires, closings, funds] = await Promise.all([
    all((a, b) => db.from("investor_applications").select("id, user_id, offering_id, status, funding_status, commitment_cents").order("id").range(a, b)),
    all((a, b) => db.from("investor_onboardings").select("id, application_id, funding_status, is_test_investor").not("application_id", "is", null).is("removed_at", null).is("merged_into_onboarding_id", null).order("id").range(a, b)),
    all((a, b) => db.from("bank_transactions").select("id, matched_application_id, amount_cents, posted_on, name").not("matched_application_id", "is", null).gt("amount_cents", 0).order("id").range(a, b)),
    all((a, b) => db.from("investor_onboarding_events").select("id, subject_id").eq("event", "bank_transaction_matched").order("id").range(a, b)),
    all((a, b) => db.from("bank_reconciliations").select("id, bank_transaction_id, matched_application_id").in("status", ["posted", "reconciled"]).in("transaction_type", ["investor_contribution", "subscription_receipt"]).not("matched_application_id", "is", null).order("id").range(a, b)),
    all((a, b) => db.from("wire_confirmations").select("id, application_id").eq("status", "approved").order("id").range(a, b)),
    all((a, b) => db.from("application_closings").select("id, application_id").order("id").range(a, b)),
    all((a, b) => db.from("offerings").select("id, name").order("id").range(a, b)),
  ]);

  const userIds = [...new Set(applications.map((a) => String(a.user_id ?? "")).filter(Boolean))];
  const names = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 200) {
    const { data, error } = await db.from("profiles").select("user_id, legal_name").in("user_id", userIds.slice(i, i + 200));
    if (error) throw new Error("The funding check couldn't read every record. Try again.");
    for (const p of (data ?? []) as any[]) names.set(String(p.user_id), String(p.legal_name ?? ""));
  }

  // Posted receipts may point at a deposit that was never matched on the bank screen.
  const lineIds = new Set(bankLines.map((l) => String(l.id)));
  const extraIds = posted.map((p) => String(p.bank_transaction_id)).filter((id) => id && !lineIds.has(id));
  const extraLines: any[] = [];
  for (let i = 0; i < extraIds.length; i += 200) {
    const { data } = await db.from("bank_transactions").select("id, amount_cents, posted_on, name").in("id", extraIds.slice(i, i + 200));
    extraLines.push(...((data ?? []) as any[]));
  }
  const postedApp = new Map(posted.map((p) => [String(p.bank_transaction_id), String(p.matched_application_id)]));

  const rows = buildFundingMismatches({
    applications: applications.map((a) => ({
      id: String(a.id), offeringId: String(a.offering_id), investorName: names.get(String(a.user_id ?? "")) ?? "",
      status: (a.status ?? null) as string | null, fundingStatus: (a.funding_status ?? null) as string | null,
      commitmentCents: a.commitment_cents == null ? null : Number(a.commitment_cents),
    })),
    investments: investments.map((i) => ({ id: String(i.id), applicationId: String(i.application_id), fundingStatus: (i.funding_status ?? null) as string | null, isTest: Boolean(i.is_test_investor) })),
    matchedBankLines: [
      ...bankLines.map((l) => ({ id: String(l.id), applicationId: String(l.matched_application_id), amountCents: Number(l.amount_cents ?? 0), postedOn: (l.posted_on ?? null) as string | null, name: (l.name ?? null) as string | null })),
      ...extraLines.filter((l) => Number(l.amount_cents ?? 0) > 0).map((l) => ({ id: String(l.id), applicationId: postedApp.get(String(l.id)) ?? "", amountCents: Number(l.amount_cents ?? 0), postedOn: (l.posted_on ?? null) as string | null, name: (l.name ?? null) as string | null })),
    ],
    postedReceipts: posted.map((p) => ({ bankTransactionId: String(p.bank_transaction_id), applicationId: String(p.matched_application_id) })),
    countedBankLineIds: countedEvents.map((e) => String(e.subject_id)),
    approvedWireApplicationIds: wires.map((w) => String(w.application_id)),
    closedApplicationIds: closings.map((c) => String(c.application_id)),
    fundNames: Object.fromEntries(funds.map((f) => [String(f.id), String(f.name ?? "Fund")])),
  });
  return { checkedAt: new Date().toISOString(), rows };
}
