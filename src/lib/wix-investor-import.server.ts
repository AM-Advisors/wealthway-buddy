import { effectiveWixFundId, latestAssociations, type WixAssociation } from "@/lib/wix-association-model";
import { wixInvestorDraft, type WixImportSource } from "@/lib/wix-investor-import-model";

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const EVENT = "wix_investor_imported";

async function linkedFund(wixFundId: string, offeringId: string) {
  const db = await admin();
  const result = await db.from("wix_staging_associations").select("kind, wix_id, offering_id, wix_fund_id, created_at")
    .order("created_at", { ascending: false }).limit(10000);
  if (result.error || result.data?.length === 10000) throw new Error("Couldn't verify every fund connection. Ask Operations to review.");
  const rows = (result.data ?? []) as WixAssociation[];
  if (latestAssociations(rows, "fund").get(wixFundId)?.offering_id !== offeringId) throw new Error("The fund connection changed. Refresh and confirm the correct fund first.");
  const fund = await db.from("offerings").select("id, name").eq("id", offeringId).is("consolidated_into", null).maybeSingle();
  if (fund.error || !fund.data) throw new Error("The connected fund is unavailable.");
  return { db, name: String(fund.data.name), assignments: latestAssociations(rows, "investment") };
}

function source(row: any): WixImportSource {
  return { wixId: String(row.wix_id), fullName: row.full_name, entityName: row.entity_name && row.entity_name !== "N/A" ? row.entity_name : null,
    email: row.email, details: row.details ?? {}, committedCents: Number(row.committed_cents), receivedCents: Number(row.received_cents) };
}

async function imported(db: any, offeringId: string, wixId: string) {
  const r = await db.from("investor_onboarding_events").select("onboarding_id")
    .eq("offering_id", offeringId).eq("event", EVENT).contains("detail", { wixId }).order("created_at", { ascending: false }).limit(1);
  if (r.error) throw new Error("Couldn't check earlier imports. Nothing new was imported.");
  return r.data?.[0]?.onboarding_id as string | undefined;
}

export async function previewInvestorImport(userId: string, input: { wixFundId: string; offeringId: string }) {
  await (await import("@/lib/investor-onboarding.server")).assertStaff(userId);
  const { db, name, assignments } = await linkedFund(input.wixFundId, input.offeringId);
  const movedIds = [...assignments.values()].filter((a) => a.wix_fund_id === input.wixFundId).map((a) => a.wix_id);
  const fields = "wix_id, wix_fund_id, full_name, entity_name, email, committed_cents, received_cents, details";
  const [own, moved, events] = await Promise.all([
    db.from("wix_investment_staging").select(fields).eq("wix_fund_id", input.wixFundId).order("wix_id").limit(2000),
    movedIds.length ? db.from("wix_investment_staging").select(fields).in("wix_id", movedIds).order("wix_id").limit(2000) : { data: [], error: null },
    db.from("investor_onboarding_events").select("detail").eq("offering_id", input.offeringId).eq("event", EVENT).order("created_at", { ascending: false }).limit(5000),
  ]);
  if (own.error || moved.error || events.error || own.data?.length === 2000 || moved.data?.length === 2000 || events.data?.length === 5000) throw new Error("Couldn't read the complete import list. Try again or ask Operations to review.");
  const done = new Set((events.data ?? []).map((e: any) => e.detail?.wixId));
  const unique = new Map<string, any>([...(own.data ?? []), ...(moved.data ?? [])].map((r: any) => [r.wix_id, r]));
  const rows = [...unique.values()].filter((r) => effectiveWixFundId(r.wix_fund_id, assignments.get(r.wix_id)) === input.wixFundId).map((r) => {
    const w = source(r);
    let issue: string | null = null;
    let phone = ""; let address = "";
    try { const d = wixInvestorDraft(w, input.offeringId); phone = d.person.phone ?? ""; address = [d.person.addressLine1, d.person.city, d.person.region, d.person.postalCode, d.person.country].filter(Boolean).join(", "); }
    catch (e) { issue = (e as Error).message; }
    return { wixId: w.wixId, name: w.entityName || w.fullName || "Unnamed investor", email: w.email, phone, address,
      committedCents: w.committedCents, receivedCents: w.receivedCents, imported: done.has(w.wixId), issue };
  });
  return { offeringId: input.offeringId, fundName: name, rows };
}

/** One investor per call keeps the Worker request bounded. A durable source event protects retries. */
export async function importInvestor(userId: string, input: { wixFundId: string; offeringId: string; wixId: string }) {
  await (await import("@/lib/investor-onboarding.server")).assertStaff(userId);
  const { withPersonCreationLock } = await import("@/lib/person-resolution.server");
  return withPersonCreationLock({ fullName: `Wix import ${input.offeringId} ${input.wixId}` }, async () => {
    const { db, assignments } = await linkedFund(input.wixFundId, input.offeringId);
    const priorId = await imported(db, input.offeringId, input.wixId);
    if (priorId) return { onboardingId: priorId, alreadyImported: true };
    const r = await db.from("wix_investment_staging").select("wix_id, wix_fund_id, full_name, entity_name, email, committed_cents, received_cents, details").eq("wix_id", input.wixId).maybeSingle();
    if (r.error || !r.data || effectiveWixFundId(r.data.wix_fund_id, assignments.get(input.wixId)) !== input.wixFundId) throw new Error("This investor is no longer assigned to that fund. Refresh first.");
    const w = source(r.data);
    const { createInvestor } = await import("@/lib/investor-record.server");
    const created = await createInvestor(userId, wixInvestorDraft(w, input.offeringId));
    if (!created.onboardingId) throw new Error("The investor couldn't be saved.");
    // Wix received amounts are evidence only, never reconciled funding or inferred signatures.
    const saved = await db.from("investor_onboarding_events").insert({ onboarding_id: created.onboardingId, offering_id: input.offeringId,
      event: EVENT, actor_user_id: userId, actor_role: "harmonious",
      detail: { wixId: input.wixId, wixFundId: input.wixFundId, commitmentCents: w.committedCents, receivedCents: w.receivedCents, historicalReviewRequired: true } });
    if (saved.error) throw new Error("The investor was saved, but the import receipt wasn't. Ask Operations to review before retrying.");
    const readback = await db.from("investor_onboardings").select("id").eq("id", created.onboardingId).eq("offering_id", input.offeringId).maybeSingle();
    if (readback.error || !readback.data) throw new Error("The import was recorded, but couldn't be read back. Refresh before retrying.");
    return { onboardingId: created.onboardingId, alreadyImported: false };
  });
}