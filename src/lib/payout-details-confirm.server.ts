/**
 * Confirming an investor's payout bank details as a separate step after they are entered.
 * Harmonious, or the fund's own manager, records how the details were checked. Nothing is sent
 * or paid here; final approval and recording a payment remain their own steps.
 */
import { payoutConfirmError, payoutLineBelongs, payoutWaitingPeriodWaived } from "@/lib/payout-details-confirm";

const db = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const OPEN = ["pending_verification", "pending_review"];
const LOCKED_BATCH = ["approved", "executing", "completed", "superseded", "cancelled"];

async function scope(userId: string, onboardingId: string) {
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, investor_user_id, investment_profile_id, removed_at, merged_into_onboarding_id").eq("id", onboardingId).maybeSingle();
  if (!ob || ob.removed_at || ob.merged_into_onboarding_id) throw new Error("That investor record was not found.");
  const { distributionAuthority, maskedInstruction, recordDistributionEvent } = await import("@/lib/distributions.server");
  // Exact fund only: Harmonious with approval rights, or this fund's own manager.
  const { actor, role } = await distributionAuthority(userId, String(ob.offering_id), "final_approve");
  const owner = ob.investor_user_id ? String(ob.investor_user_id) : null;
  const profile = ob.investment_profile_id ? String(ob.investment_profile_id) : null;
  // Details an investor saved on their own screen carry no fund and count for every fund they are in.
  let q = d.from("investor_payment_instructions").select("*").is("revoked_at", null).order("version", { ascending: false }).limit(20);
  q = owner ? q.eq("investor_user_id", owner).or(`offering_id.eq.${ob.offering_id},offering_id.is.null`) : q.is("investor_user_id", null).eq("investment_profile_id", profile).eq("offering_id", ob.offering_id);
  const { data: rows } = owner || profile ? await q : { data: [] as any[] };
  const list = (rows ?? []) as any[];
  return { d, ob, actor, role, owner, profile, pending: list.find((r) => OPEN.includes(String(r.status))) ?? null, approved: list.find((r) => String(r.status) === "approved") ?? null, maskedInstruction, recordDistributionEvent };
}

/** What is on file for this investor in this fund: masked only, never full account numbers. */
export async function payoutDetailsStatus(userId: string, onboardingId: string) {
  const s = await scope(userId, onboardingId);
  // Other methods saved for the same account (wire and ACH into one account are one set of details).
  const ids = [s.pending?.id, s.approved?.id].filter(Boolean).map(String);
  let others = new Map<string, { method: string; maskedRouting: string | null }[]>();
  if (ids.length) {
    let hq = s.d.from("investor_payment_instructions").select("*").order("version", { ascending: false }).limit(60);
    hq = s.owner ? hq.eq("investor_user_id", s.owner) : hq.is("investor_user_id", null).eq("investment_profile_id", s.profile);
    const { data: history } = await hq;
    const { maskedCurrentAccounts } = await import("@/lib/distributions.server");
    others = new Map(maskedCurrentAccounts((history ?? []) as any[]).map((a: any) => [String(a.id), a.otherMethods]));
  }
  const withOthers = (row: any) => { const m = s.maskedInstruction(row); return m ? { ...m, otherMethods: others.get(m.id) ?? [] } : null; };
  return {
    pending: withOthers(s.pending),
    approved: withOthers(s.approved),
    canConfirm: Boolean(s.pending) && s.owner !== s.actor.userId,
    enteredByYou: Boolean(s.pending) && String(s.pending.created_by ?? "") === s.actor.userId,
    ownInvestment: s.owner === s.actor.userId,
  };
}

export async function confirmPayoutDetails(userId: string, input: { onboardingId: string; method: string; note: string }) {
  const s = await scope(userId, input.onboardingId);
  const problem = payoutConfirmError({ method: input.method, note: input.note, actorUserId: s.actor.userId, investorUserId: s.owner, hasPending: Boolean(s.pending) });
  if (problem) throw new Error(problem);
  const instruction = s.pending;
  const now = new Date().toISOString();
  const note = input.note.trim();
  const { data: change } = await s.d.from("payment_instruction_changes").select("*").eq("instruction_id", instruction.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const enteredBy = String(change?.requested_by ?? instruction.created_by ?? "") || null;
  const selfApproved = enteredBy === s.actor.userId;
  if (selfApproved) {
    const { selfApprove } = await import("@/lib/self-approval.server");
    await selfApprove(s.actor.userId, "payout_details_confirm", [instruction.id, change?.id ?? null], note);
  }
  const waive = payoutWaitingPeriodWaived({ coolingOffUntil: instruction.cooling_off_until ?? null, nowIso: now, enteredBy, confirmedBy: s.actor.userId });
  const { data: saved, error } = await s.d.from("investor_payment_instructions").update({
    verification_status: "verified", verification_method: input.method, verified_by: s.actor.userId, verified_at: now,
    status: "approved", approved_by: s.actor.userId, approved_at: now, effective_date: now.slice(0, 10),
    ...(instruction.offering_id ? {} : { offering_id: s.ob.offering_id }),
    ...(waive ? { cooling_off_waived_by: s.actor.userId, cooling_off_waiver_reason: note } : {}),
  }).eq("id", instruction.id).in("status", OPEN).select("*").maybeSingle();
  if (error) throw new Error("These bank details could not be confirmed. Try again.");
  if (!saved) throw new Error("These bank details changed while you were confirming. Refresh and check them again.");
  if (instruction.supersedes_id) await s.d.from("investor_payment_instructions").update({ status: "superseded", superseded_at: now }).eq("id", instruction.supersedes_id).eq("status", "approved");
  if (change) {
    await s.d.from("payment_instruction_changes").update({
      status: "approved", reviewed_by: change.reviewed_by ?? s.actor.userId, reviewed_at: change.reviewed_at ?? now, approved_by: s.actor.userId, approved_at: now,
      independent_notice_sent_at: change.independent_notice_sent_at ?? now, independent_notice_channel: change.independent_notice_channel ?? input.method,
    }).eq("id", change.id);
  }
  // Open payment lines for this investor in this fund now use the confirmed details. Approved distributions stay frozen.
  // A line can be recorded before the investor had a sign-in, so it is found by the investment's own profile first.
  let lq = s.d.from("distribution_lines").select("id, batch_id, payment_state, investor_user_id, investment_profile_id").eq("offering_id", s.ob.offering_id);
  lq = s.owner && s.profile ? lq.or(`investment_profile_id.eq.${s.profile},investor_user_id.eq.${s.owner}`) : s.owner ? lq.eq("investor_user_id", s.owner) : lq.eq("investment_profile_id", s.profile);
  const { data: found } = await lq;
  const lines = ((found ?? []) as any[]).filter((l) => payoutLineBelongs(l, { investorUserId: s.owner, profileId: s.profile }));
  const batchIds = [...new Set(((lines ?? []) as any[]).map((l) => String(l.batch_id)))];
  const { data: batches } = batchIds.length ? await s.d.from("distribution_batches").select("id, status").in("id", batchIds) : { data: [] as any[] };
  const open = new Set(((batches ?? []) as any[]).filter((b) => !LOCKED_BATCH.includes(String(b.status))).map((b) => String(b.id)));
  const bind = ((lines ?? []) as any[]).filter((l) => open.has(String(l.batch_id))).map((l) => String(l.id));
  if (bind.length) {
    await s.d.from("distribution_lines").update({ payment_instruction_id: saved.id, payment_instruction_version: saved.version, payment_method: saved.method, destination_verified: true }).in("id", bind);
  }
  await s.recordDistributionEvent({
    offeringId: s.ob.offering_id, instructionId: String(saved.id), instructionChangeId: change?.id ? String(change.id) : null,
    event: "payment_instruction_approved", toStatus: "approved", reason: note,
    detail: { confirmedHow: input.method, selfApproved, waitingPeriodWaived: waive, linesUpdated: bind.length, onboardingId: s.ob.id },
    actorUserId: s.actor.userId, actorRole: s.role,
  });
  const waiting = !waive && saved.cooling_off_until && new Date(saved.cooling_off_until).getTime() > Date.now() ? String(saved.cooling_off_until) : null;
  return { ok: true, selfApproved, linesUpdated: bind.length, waitingUntil: waiting };
}
