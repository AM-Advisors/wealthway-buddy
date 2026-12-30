/**
 * Everything on file for one investor's payout bank details, for the people who run a
 * distribution: Harmonious and the manager of that exact fund. Masked by default; full
 * numbers are returned only on an explicit request, and every such opening is logged.
 * Reading here never confirms details, approves anything or records a payment.
 */
import { bankStatusLabel, bankViewAllowed, enteredByLabel, splitBankVersions } from "@/lib/bank-instructions-view";

const db = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

export async function bankInstructionsView(userId: string, input: { onboardingId?: string | null | undefined; lineId?: string | null | undefined; reveal: boolean }) {
  const d = await db();
  const { distributionRole, distributionAuthority, destinationFromRow, maskedCurrentAccounts, recordDistributionEvent } = await import("@/lib/distributions.server");

  let offeringId: string | null = null;
  let owner: string | null = null;
  let profile: string | null = null;
  let onboardingId: string | null = null;
  let investorName: string | null = null;

  if (input.lineId) {
    const { data: line } = await d.from("distribution_lines").select("id, offering_id, investor_user_id, investment_profile_id, display_name").eq("id", input.lineId).maybeSingle();
    if (!line) throw new Error("That distribution line was not found.");
    offeringId = String(line.offering_id);
    owner = line.investor_user_id ? String(line.investor_user_id) : null;
    profile = line.investment_profile_id ? String(line.investment_profile_id) : null;
    investorName = line.display_name ?? null;
    let oq = d.from("investor_onboardings").select("id").eq("offering_id", offeringId).is("removed_at", null).is("merged_into_onboarding_id", null).limit(1);
    oq = profile ? oq.eq("investment_profile_id", profile) : owner ? oq.eq("investor_user_id", owner) : oq.eq("id", "00000000-0000-0000-0000-000000000000");
    const { data: obs } = await oq;
    onboardingId = obs?.[0]?.id ? String(obs[0].id) : null;
  } else if (input.onboardingId) {
    const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, investor_user_id, investment_profile_id, removed_at, merged_into_onboarding_id").eq("id", input.onboardingId).maybeSingle();
    if (!ob || ob.removed_at || ob.merged_into_onboarding_id) throw new Error("That investor record was not found.");
    offeringId = String(ob.offering_id);
    owner = ob.investor_user_id ? String(ob.investor_user_id) : null;
    profile = ob.investment_profile_id ? String(ob.investment_profile_id) : null;
    onboardingId = String(ob.id);
  } else {
    throw new Error("Choose an investor first.");
  }

  // Exact fund only, re-checked on every call.
  const { role } = await distributionRole(userId, offeringId);
  if (!bankViewAllowed(role)) throw new Error("Not permitted: only Harmonious or this fund's manager can open an investor's bank instructions.");
  // The same authority that confirms details, records payments or prepares the distribution; any one is enough.
  let actor: { userId: string } | null = null;
  let refusal: unknown = null;
  for (const action of ["final_approve", "execute", "prepare"] as const) {
    try { actor = (await distributionAuthority(userId, offeringId, action)).actor; break; } catch (e) { refusal = e; }
  }
  if (!actor) throw refusal instanceof Error ? refusal : new Error("Not permitted.");

  // Details an investor saved on their own screen carry no fund and count for every fund they are in.
  let rows: any[] = [];
  if (owner || profile) {
    let q = d.from("investor_payment_instructions").select("*").order("created_at", { ascending: false }).limit(60);
    q = owner
      ? q.eq("investor_user_id", owner).or(`offering_id.eq.${offeringId},offering_id.is.null`)
      : q.is("investor_user_id", null).eq("investment_profile_id", profile).eq("offering_id", offeringId);
    const { data, error } = await q;
    if (error) throw new Error("The bank instructions could not be loaded. Try again.");
    rows = (data ?? []) as any[];
  }
  const ids = rows.map((r) => String(r.id));

  // Who entered each one, from the save history.
  const { data: events } = ids.length
    ? await d.from("distribution_events").select("instruction_id, actor_user_id, actor_role, created_at").eq("event", "payment_instruction_requested").in("instruction_id", ids)
    : { data: [] as any[] };
  const saveEvent = new Map<string, any>();
  for (const e of (events ?? []) as any[]) if (!saveEvent.has(String(e.instruction_id))) saveEvent.set(String(e.instruction_id), e);
  const authorIds = [...new Set(rows.map((r) => String(saveEvent.get(String(r.id))?.actor_user_id ?? r.created_by ?? "")).filter(Boolean))];
  // profiles.user_id is the account id the history stores; profiles.id is a different key.
  const { data: people } = authorIds.length ? await d.from("profiles").select("user_id, legal_name, email").in("user_id", authorIds) : { data: [] as any[] };
  const person = new Map(((people ?? []) as any[]).map((p) => [String(p.user_id), p]));

  const others = new Map<string, { method: string; maskedRouting: string | null }[]>(
    maskedCurrentAccounts(rows.filter((r) => !r.revoked_at)).map((a: any) => [String(a.id), a.otherMethods ?? []]),
  );

  const entries = rows.map((r) => {
    const ev = saveEvent.get(String(r.id));
    const authorId = String(ev?.actor_user_id ?? r.created_by ?? "") || null;
    const p = authorId ? person.get(authorId) : null;
    const full = input.reveal ? destinationFromRow(r) : null;
    return {
      id: String(r.id),
      version: Number(r.version ?? 1),
      method: String(r.method ?? "wire"),
      status: String(r.status ?? "draft"),
      statusLabel: bankStatusLabel(String(r.status ?? "draft"), String(r.verification_status ?? "unverified")),
      beneficiaryName: (r.beneficiary_name as string | null) ?? null,
      bankName: (r.bank_name as string | null) ?? null,
      country: (r.country as string | null) ?? null,
      currency: String(r.currency ?? "USD"),
      maskedAccount: (r.masked_account as string | null) ?? null,
      maskedRouting: (r.masked_routing as string | null) ?? null,
      accountNumber: full ? (full.accountNumber ?? null) : null,
      routingNumber: full ? (full.routingNumber ?? null) : null,
      swift: full ? (full.swift ?? null) : null,
      custodianAccount: full ? (full.custodianAccount ?? null) : null,
      otherMethods: others.get(String(r.id)) ?? [],
      attachedToFund: Boolean(r.offering_id),
      createdAt: String(r.created_at),
      enteredByName: (p?.legal_name as string | null) ?? null,
      enteredByEmail: (p?.email as string | null) ?? null,
      enteredAs: enteredByLabel(ev?.actor_role ?? null, Boolean(authorId && owner && authorId === owner)),
      confirmedAt: (r.verified_at as string | null) ?? null,
      waitingUntil: r.cooling_off_until && !r.cooling_off_waived_by && new Date(r.cooling_off_until).getTime() > Date.now() ? String(r.cooling_off_until) : null,
      hasDocument: Boolean(r.instruction_document_path),
      documentName: (r.instruction_document_name as string | null) ?? null,
      documentUploadedAt: (r.instruction_document_uploaded_at as string | null) ?? null,
    };
  });

  if (input.reveal && entries.length) {
    await recordDistributionEvent({
      offeringId, instructionId: entries[0]!.id, event: "payment_instruction_viewed",
      detail: { instructionIds: ids, onboardingId, lineId: input.lineId ?? null, fullNumbers: true },
      actorUserId: actor.userId, actorRole: role,
    });
  }

  return { ...splitBankVersions(entries), revealed: input.reveal && entries.length > 0, onboardingId, investorName };
}
