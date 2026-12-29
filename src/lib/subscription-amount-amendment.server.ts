import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOnboardingAccess, investorDeskActor } from "./investor-onboarding.server";
import { dateAmendmentSources } from "./subscription-date-amendment.server";
import { agreementAmountProblem } from "./investor-amounts";
import { amountAmendmentProblem, amountAmendmentStale, amountAmendmentText, type AmountAmendment, type AmountAmendmentInput } from "./subscription-amount-amendment";

const db = () => supabaseAdmin as any;

async function access(userId: string, onboardingId: string, manage = false) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  if (a.row.removed_at || a.row.merged_into_onboarding_id) throw new Error("This investment is not available.");
  if (manage) { const actor = await investorDeskActor(userId, a.row.offering_id); if (actor.viaTeam) throw new Error("Only the fund manager or Harmonious can prepare amendments."); }
  return a;
}

/** Signed, committed and received for this exact investment, plus capital called to date. Read only. */
async function facts(row: any) {
  const amounts = (await (await import("./investor-amounts.server")).investorAmountsFor(db(), [row])).get(String(row.id)) ?? null;
  const { data: lines, error } = await db().from("capital_call_lines").select("called_cents, capital_calls!inner(status)").eq("onboarding_id", row.id).eq("capital_calls.status", "published").limit(500);
  // Called capital is context for the amendment text only; if it cannot be read it is left out rather than guessed.
  const calledCents = error ? null : ((lines ?? []) as any[]).reduce((sum, l) => sum + Number(l.called_cents ?? 0), 0);
  return { amounts, calledCents };
}

function view(r: any): AmountAmendment {
  return { id: String(r.id), signedCents: Number(r.signed_amount_cents), newCents: Number(r.new_amount_cents), reason: String(r.reason), text: String(r.amendment_text), status: String(r.status), requestedAt: String(r.requested_at), signedAt: r.signed_at ?? null, signerName: r.signer_name ?? null };
}

export async function listAmountAmendments(userId: string, onboardingId: string) {
  const a = await access(userId, onboardingId);
  const team = a.role === "staff" || a.role === "manager";
  const { data, error } = await db().from("subscription_amount_amendments").select("*").eq("onboarding_id", onboardingId).order("requested_at", { ascending: false }).order("id").limit(100);
  if (error) throw new Error("Amount amendments could not be loaded.");
  const f = await facts(a.row);
  const names = team ? await (await import("./subscription-commitment.server")).investmentNames(db(), a.row) : null;
  const canSign = a.row.investor_user_id === userId;
  const amendments = ((data ?? []) as any[]).map(view);
  const signingBlockers = canSign && amendments.some((r) => r.status === "open") ? await (await import("./investor-onboarding.server")).onboardingSigningBlockers(onboardingId) : [];
  return { canManage: team, canSign, signingBlockers, agreement: team ? await latestAgreementAmount(onboardingId) : null, amounts: f.amounts, calledCents: team ? f.calledCents : null, names, sources: team ? await dateAmendmentSources(a.row) : [], amendments };
}

async function latestAgreementAmount(onboardingId: string) {
  const { data, error } = await db().from("signed_agreement_amounts").select("amount_cents, found_in, created_at").eq("onboarding_id", onboardingId).order("created_at", { ascending: false }).order("id").limit(1);
  if (error) throw new Error("The recorded agreement amount could not be loaded.");
  const r = (data ?? [])[0];
  return r ? { amountCents: Number(r.amount_cents), foundIn: String(r.found_in), recordedAt: String(r.created_at) } : null;
}

/**
 * Records the amount written in the investor's signed agreement. Harmonious or this fund's manager only.
 * Adds a new entry; earlier entries stay as history. Changes no commitment, receipt or signed copy.
 */
export async function recordAgreementAmount(userId: string, input: { onboardingId: string; amountCents: number; foundIn: string; reason?: string | null | undefined }) {
  const a = await access(userId, input.onboardingId, true);
  if (a.role !== "staff" && a.role !== "manager") throw new Error("Only the fund manager or Harmonious can record the agreement amount.");
  const { docStatus } = await import("./fund-tabs.server");
  const outside = await (await import("./prior-signed-documents.server")).outsideSubscriptionStates(db(), [a.row.id]);
  const docs = docStatus(a.row, outside.get(a.row.id));
  const previous = await latestAgreementAmount(input.onboardingId);
  const problem = agreementAmountProblem({ signed: docs.startsWith("Signed") || docs.startsWith("Investor signed"), amountCents: input.amountCents, foundIn: input.foundIn, reason: input.reason ?? "", previousCents: previous?.amountCents ?? null });
  if (problem) throw new Error(problem);
  const { error } = await db().from("signed_agreement_amounts").insert({ offering_id: a.row.offering_id, onboarding_id: a.row.id, amount_cents: input.amountCents, found_in: input.foundIn.trim(), reason: (input.reason ?? "").trim() || null, recorded_by: userId });
  if (error) throw new Error("The agreement amount could not be saved. Please try again.");
  await db().from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "agreement_amount_recorded", actor_user_id: userId, actor_role: a.role === "staff" ? "harmonious" : "fund_manager", detail: { amountCents: input.amountCents, previousCents: previous?.amountCents ?? null, foundIn: input.foundIn.trim() } }).then(() => null, () => null);
  return { ok: true };
}

export async function requestAmountAmendment(userId: string, input: AmountAmendmentInput) {
  const a = await access(userId, input.onboardingId, true);
  const f = await facts(a.row);
  const { data: open, error: openError } = await db().from("subscription_amount_amendments").select("id").eq("onboarding_id", a.row.id).eq("status", "open").limit(1);
  if (openError) throw new Error("Existing amendments could not be checked. Try again.");
  const problem = amountAmendmentProblem({ signedCents: f.amounts?.signedCents ?? null, committedCents: f.amounts?.committedCents ?? null, newAmountCents: input.newAmountCents, reason: input.reason, agreementCount: input.agreements.length, openAmendment: Boolean(open?.length) });
  if (problem) throw new Error(problem);
  const sources = await dateAmendmentSources(a.row);
  const bound = input.agreements.map((s) => { const source = sources.find((v) => v.key === s.key && v.fingerprint === s.fingerprint); if (!source) throw new Error("A selected agreement changed or is no longer available. Reload and review it again."); return source; });
  const names = await (await import("./subscription-commitment.server")).investmentNames(db(), a.row);
  const text = amountAmendmentText({ fund: names.fund, investor: names.investor, signedCents: f.amounts!.signedCents!, newCents: input.newAmountCents, reason: input.reason, calledCents: f.calledCents }, bound);
  const { data, error } = await db().from("subscription_amount_amendments").insert({ offering_id: a.row.offering_id, onboarding_id: a.row.id, agreements: bound, signed_amount_cents: f.amounts!.signedCents, new_amount_cents: input.newAmountCents, reason: input.reason, amendment_text: text, requested_by: userId }).select("id").single();
  if (error || !data) throw new Error(error?.code === "23505" ? "An amount amendment is already waiting for this investor's signature." : "The amendment could not be saved.");
  return { id: String(data.id) };
}

async function amendment(userId: string, id: string, manage = false) {
  const { data: r, error } = await db().from("subscription_amount_amendments").select("*").eq("id", id).maybeSingle();
  if (error || !r) throw new Error("That amendment is not available.");
  return { a: await access(userId, r.onboarding_id, manage), r };
}

export async function signAmountAmendment(userId: string, input: { id: string; signerName: string; agreed: boolean; text: string }) {
  const { a, r } = await amendment(userId, input.id);
  if (a.row.investor_user_id !== userId) throw new Error("Only the investor can sign this amendment from their own account.");
  if (r.status !== "open") throw new Error("This amendment is already signed or cancelled.");
  if (!input.agreed || input.signerName.trim().length < 2 || input.text !== r.amendment_text) throw new Error("Read and agree to the exact amendment, then enter your full legal name.");
  // Stale guard: the commitment and the signed originals must still be what the preparer reviewed.
  const f = await facts(a.row);
  if (amountAmendmentStale(Number(r.new_amount_cents), f.amounts?.committedCents ?? null)) throw new Error("The commitment changed after this amendment was prepared. Ask the fund to prepare a new one.");
  const sources = await dateAmendmentSources(a.row);
  if (!(r.agreements as any[]).every((s) => sources.some((v) => v.key === s.key && v.fingerprint === s.fingerprint))) throw new Error("A signed agreement changed after this amendment was prepared. Ask the fund to prepare a new one.");
  await (await import("./investor-onboarding.server")).assertOnboardingSigningVerification(a.row.id);
  // The originals are never edited: this separate signature binds this exact text only.
  const { data, error } = await db().from("subscription_amount_amendments").update({ status: "signed", signed_by: userId, signer_name: input.signerName.trim(), signed_at: new Date().toISOString(), signature: { amendmentText: r.amendment_text, agreed: true, signerName: input.signerName.trim(), disclosureVersion: 1 } }).eq("id", r.id).eq("status", "open").select("id, signed_at").maybeSingle();
  if (error || !data) throw new Error("This amendment changed. Reload before signing.");
  return { signedAt: String(data.signed_at) };
}

export async function cancelAmountAmendment(userId: string, input: { id: string; reason: string }) {
  const { r } = await amendment(userId, input.id, true);
  const { data, error } = await db().from("subscription_amount_amendments").update({ status: "cancelled", cancelled_by: userId, cancelled_at: new Date().toISOString(), cancellation_reason: input.reason }).eq("id", r.id).eq("status", "open").select("id").maybeSingle();
  if (error || !data) throw new Error("This amendment is already signed or cancelled.");
  return { ok: true };
}

export async function amountAmendmentCopy(userId: string, id: string) {
  const { a, r } = await amendment(userId, id);
  const { investmentNames, storeRecordCopy } = await import("./subscription-commitment.server");
  const names = await investmentNames(db(), a.row);
  const bytes = await (await import("./record-pdf")).buildRecordPdf({ title: "Subscription agreement amount amendment", subtitle: `${names.fund} · ${names.investor}`, sections: [{ heading: r.status === "signed" ? "Signed amendment" : "Not signed", lines: String(r.amendment_text).split("\n\n") }, { heading: "Signature record", lines: r.status === "signed" ? [`Signed by: ${r.signer_name}`, `Signed at: ${r.signed_at}`, "Separate electronic signature on this amendment only."] : [r.status === "cancelled" ? "Cancelled. This amendment did not take effect." : "Awaiting the investor's signature. This amendment has not taken effect."] }], footer: "Original agreements remain on file as signed. No money is moved by this amendment." });
  return storeRecordCopy(db(), `subscription-amount-amendments/${r.onboarding_id}/${r.id}-${r.status}.pdf`, bytes);
}
