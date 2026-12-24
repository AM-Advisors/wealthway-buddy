import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOnboardingAccess, investorDeskActor, reconcileAfter } from "./investor-onboarding.server";
import { dateAmendmentSources } from "./subscription-date-amendment.server";
import { partyAmendmentProblem, partyAmendmentText, partyEffectProblem, type AmendmentParty, type PartyAmendment, type PartyAmendmentInput, type PartySignature, type PartySigner } from "./subscription-party-amendment";
const db = () => supabaseAdmin as any;
function rows(r: any): any[] { if (r.error) throw new Error("Amendment records could not be loaded. Try again."); return r.data ?? []; }
async function manage(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  const actor = await investorDeskActor(userId, a.row.offering_id);
  if (actor.viaTeam || a.row.removed_at || a.row.merged_into_onboarding_id) throw new Error("Only the fund manager or Harmonious can prepare this amendment.");
  if (!a.row.investment_profile_id) throw new Error("Choose an investing party first.");
  const other = rows(await db().from("investor_onboardings").select("id").eq("investment_profile_id", a.row.investment_profile_id).neq("id", onboardingId).is("removed_at", null).is("merged_into_onboarding_id", null).limit(1));
  if (other.length) throw new Error("This party record is shared with another investment. Separate the exact investment's party record through Harmonious review before amending it.");
  return { ...a, actor };
}
async function parties(profileId: string): Promise<AmendmentParty[]> {
  const rels = rows(await db().from("investment_profile_relationships").select("id,person_id,role,status,is_authorized_signer,ownership_percent,amendment_proposed").eq("profile_id", profileId).or("status.eq.active,and(status.eq.removed,amendment_proposed.eq.true)").order("id").limit(101));
  if (rels.length > 100) throw new Error("More than 100 party records need review before an amendment.");
  const people = rels.length ? rows(await db().from("persons").select("id,legal_first_name,legal_last_name,kyc_status,aml_status,reverification_due_at").in("id", rels.map(r => r.person_id))) : [];
  const reviews = rels.length ? rows(await db().from("related_person_reviews").select("relationship_id").in("relationship_id", rels.map(r => r.id)).in("status", ["open", "review_later"])) : [];
  return rels.map(r => { const p = people.find(p => p.id === r.person_id); return { ...r, status: r.amendment_proposed && r.status === "removed" ? "pending_amendment" : r.status, name: p ? `${p.legal_first_name ?? ""} ${p.legal_last_name ?? ""}`.trim() : "Person", verified: Boolean(p && p.kyc_status === "approved" && p.aml_status === "approved" && (!p.reverification_due_at || p.reverification_due_at > new Date().toISOString()) && !reviews.some(v => v.relationship_id === r.id)) }; });
}
async function get(id: string) {
  const { data, error } = await db().from("subscription_party_amendments").select("*").eq("id", id).maybeSingle();
  if (error || !data) throw new Error("This amendment is not available."); return data;
}
async function myKeys(userId: string, signers: PartySigner[]) {
  const people = rows(await db().from("persons").select("id").eq("user_id", userId).in("id", signers.map(s => s.personId)));
  return signers.filter(s => people.some(p => p.id === s.personId)).map(s => s.key);
}
async function view(userId: string, r: any): Promise<PartyAmendment> {
  const signatures = rows(await db().from("subscription_party_signatures").select("signer_key,person_id,status,signed_name,recorded_at,reason").eq("amendment_id", r.id)) as PartySignature[];
  const added = (await parties(r.profile_id)).filter(p => r.added_ids.includes(p.id));
  return { id: r.id, onboardingId: r.onboarding_id, text: r.amendment_text, status: r.status, effectiveDate: r.effective_date, signers: r.signers, signatures, addedIds: r.added_ids, removedIds: r.removed_ids, problem: r.status === "open" ? partyEffectProblem(r.signers, signatures, added, r.effective_date) : null, mySignerKeys: await myKeys(userId, r.signers) };
}
export async function listPartyAmendments(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  let canManage = false; let canReview = false;
  if (["staff", "manager"].includes(a.role)) { const actor = await investorDeskActor(userId, a.row.offering_id); canManage = !actor.viaTeam; canReview = actor.isStaff; }
  const all = rows(await db().from("subscription_party_amendments").select("*").eq("onboarding_id", onboardingId).order("requested_at", { ascending: false }).limit(51));
  if (all.length > 50) throw new Error("More than 50 amendments need a history review.");
  return { canManage, canReview, parties: canManage && a.row.investment_profile_id ? await parties(a.row.investment_profile_id) : [], sources: canManage ? await dateAmendmentSources(a.row) : [], amendments: await Promise.all(all.map(r => view(userId, r))) };
}
export async function partyAmendmentDetail(userId: string, id: string) {
  const r = await get(id);
  const keys = await myKeys(userId, r.signers);
  if (!keys.length) { await manage(userId, r.onboarding_id); }
  return view(userId, r);
}
export async function addAmendmentParty(userId: string, input: { onboardingId: string; firstName: string; lastName: string; email: string; role: "member" | "joint_owner" }) {
  const a = await manage(userId, input.onboardingId);
  const open = rows(await db().from("subscription_party_amendments").select("id").eq("onboarding_id", input.onboardingId).eq("status", "open").limit(1));
  if (open.length) throw new Error("Cancel the open amendment before proposing another party.");
  return (await import("./related-person.server")).addRelatedPerson({ profileId: a.row.investment_profile_id, offeringId: a.row.offering_id, firstName: input.firstName, lastName: input.lastName, email: input.email, role: input.role, isSigner: false, initialStatus: "removed", amendmentProposed: true, actorUserId: userId, entrySource: "subscription_party_amendment" });
}
export async function requestPartyAmendment(userId: string, input: PartyAmendmentInput) {
  const a = await manage(userId, input.onboardingId); const ps = await parties(a.row.investment_profile_id);
  const problem = partyAmendmentProblem(input, ps); if (problem) throw new Error(problem);
  const sources = await dateAmendmentSources(a.row);
  const bound = input.agreements.map(s => { const p = sources.find(v => v.key === s.key && v.fingerprint === s.fingerprint); if (!p) throw new Error("An original agreement changed. Reload and review again."); return p; });
  const signers: PartySigner[] = ps.filter(p => p.status === "active" || input.addedIds.includes(p.id)).map(p => ({ key: p.id, personId: p.person_id, name: p.name, role: input.removedIds.includes(p.id) ? "removed" : input.addedIds.includes(p.id) ? "added" : "continuing" }));
  const people = rows(await db().from("persons").select("id,legal_first_name,legal_last_name").eq("id", a.row.person_id)); const main = people[0];
  if (!main) throw new Error("The current investor's exact identity is missing.");
  if (!signers.some(s => s.personId === main.id)) signers.push({ key: `investor:${main.id}`, personId: main.id, name: `${main.legal_first_name ?? ""} ${main.legal_last_name ?? ""}`.trim(), role: "continuing" });
  const fund = rows(await db().from("fund_signatories").select("person_id").eq("offering_id", a.row.offering_id).eq("status", "active").eq("is_primary", true).limit(1))[0];
  if (!fund) throw new Error("Record the fund's primary authorized signatory first.");
  const fp = rows(await db().from("persons").select("legal_first_name,legal_last_name").eq("id", fund.person_id))[0];
  signers.push({ key: `fund:${fund.person_id}`, personId: fund.person_id, name: `${fp?.legal_first_name ?? ""} ${fp?.legal_last_name ?? ""}`.trim(), role: "fund" });
  const { data, error } = await db().from("subscription_party_amendments").insert({ offering_id: a.row.offering_id, onboarding_id: input.onboardingId, profile_id: a.row.investment_profile_id, agreements: bound, before_parties: ps.filter(p => p.status === "active" || input.addedIds.includes(p.id)).map(p => ({ ...p, status: p.status === "pending_amendment" ? "removed" : p.status })), added_ids: input.addedIds, removed_ids: input.removedIds, signers, amendment_text: partyAmendmentText(input, ps, bound), reason: input.reason, effective_date: input.effectiveDate, requested_by: userId }).select("id").single();
  if (error || !data) throw new Error("The amendment could not be saved. Another amendment may already be open.");
  return { id: String(data.id) };
}
export async function signPartyAmendment(userId: string, input: { id: string; signerKey: string; name: string; agreed: boolean; text: string }) {
  const r = await get(input.id); const keys = await myKeys(userId, r.signers);
  if (r.status !== "open" || !keys.includes(input.signerKey) || !input.agreed || input.text !== r.amendment_text) throw new Error("Only the designated person may sign this exact open amendment with consent.");
  const signer = (r.signers as PartySigner[]).find(s => s.key === input.signerKey)!;
  const person = rows(await db().from("persons").select("kyc_status,aml_status,reverification_due_at").eq("id", signer.personId))[0];
  if (!person || person.kyc_status !== "approved" || (person.reverification_due_at && person.reverification_due_at <= new Date().toISOString()) || !["approved", "pending"].includes(person.aml_status)) throw new Error("Complete the person's identity check before signing. Failed or unstarted screening cannot be bypassed.");
  if (signer.role === "fund") { const fund = rows(await db().from("fund_signatories").select("id").eq("offering_id", r.offering_id).eq("person_id", signer.personId).eq("status", "active")); if (!fund.length) throw new Error("Fund signing authority changed."); }
  const { error } = await db().from("subscription_party_signatures").insert({ amendment_id: r.id, signer_key: signer.key, person_id: signer.personId, status: "signed", actor_id: userId, signed_name: input.name, signed_text: input.text });
  if (error) throw new Error("The signature could not be saved or was already recorded.");
  return { ok: true };
}
export async function excuseAmendmentSigner(userId: string, input: { id: string; signerKey: string; reason: string; file: any; reviewed: boolean }) {
  const r = await get(input.id); const a = await manage(userId, r.onboarding_id);
  if (!a.actor.isStaff || !input.reviewed || r.status !== "open") throw new Error("Harmonious must explicitly review inability evidence before recording an exception.");
  const signer = (r.signers as PartySigner[]).find(s => s.key === input.signerKey && s.role === "removed"); if (!signer) throw new Error("An exception is available only for a removed party.");
  const file = (await import("./transfer-paperwork.server")).transferPaperworkBytes(input.file);
  const doc = await (await import("./investor-extras.server")).uploadDocFor(userId, { onboardingId: r.onboarding_id, kind: "membership_transfer", ...input.file, contentType: file.contentType });
  const { error } = await db().from("subscription_party_signatures").insert({ amendment_id: r.id, signer_key: signer.key, person_id: signer.personId, status: "excused", actor_id: userId, reason: input.reason, evidence_document_id: doc.id });
  if (error) throw new Error("This exception was not accepted. Check your review authority and whether evidence is already recorded.");
  return { ok: true };
}
export async function finishPartyAmendment(userId: string, input: { id: string; cancel: boolean; reason: string }) {
  const r = await get(input.id); await manage(userId, r.onboarding_id);
  if (input.cancel) {
    if (input.reason.trim().length < 3) throw new Error("Explain why the amendment is cancelled.");
    const { data, error } = await db().from("subscription_party_amendments").update({ status: "cancelled", closed_by: userId, cancellation_reason: input.reason }).eq("id", r.id).eq("status", "open").select("id").maybeSingle();
    if (error || !data) throw new Error("This amendment is already closed.");
  } else {
    const current = await view(userId, r); if (current.problem) throw new Error(current.problem);
    const { error } = await db().rpc("complete_party_amendment", { _id: r.id, _actor: userId });
    if (error) throw new Error(String(error.message || "The party records changed. Review before applying."));
    await reconcileAfter([r.onboarding_id], { actorUserId: userId, trigger: "subscription_party_amendment" });
  }
  return { ok: true };
}
export async function partyAmendmentCopy(userId: string, id: string) {
  const v = await partyAmendmentDetail(userId, id);
  const bytes = await (await import("./record-pdf")).buildRecordPdf({ title: "Subscription agreement party amendment", sections: [{ heading: v.status === "effective" ? "Effective amendment" : "Not effective", lines: v.text.split("\n\n") }, { heading: "Signatures and reviewed exceptions", lines: v.signers.map(s => { const x = v.signatures.find(x => x.signer_key === s.key); return `${s.name} (${s.role}): ${x ? x.status === "signed" ? `Signed by ${x.signed_name} at ${x.recorded_at}` : `Unable to sign, evidence reviewed at ${x.recorded_at}. Reason: ${x.reason}` : "Awaiting signature"}`; }) }], footer: "Earlier agreements and actual signing timestamps remain unchanged." });
  return (await import("./subscription-commitment.server")).storeRecordCopy(db(), `subscription-party-amendments/${v.onboardingId}/${v.id}-${v.status}-${v.signatures.length}.pdf`, bytes);
}