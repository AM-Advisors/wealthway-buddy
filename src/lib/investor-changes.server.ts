/**
 * Membership transfers and updated signature requests (server-only).
 * Both sit beside the investor's canonical records: a transfer moves amounts between two
 * investments of the same fund only through complete_membership_transfer (one transaction,
 * both sides logged); an updated signature is its own signed record and never rewrites a
 * signed copy, a signing request, a stage or a funding status. No money moves.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { investorDeskActor, onboardingActor, reconcileAfter } from "@/lib/investor-onboarding.server";
import { formProfileType } from "@/lib/investor-record-model";
import {
  changedDetails, cleanDetails, detailsProblem, EMPTY_DETAILS, holdingCents, isDetailMode, partyName, signatureRequestProblem, signatureUpdateDisclosures,
  signatureUpdateProblem, SIGNATURE_UPDATE_DISCLOSURE_VERSION, stableDetailsText, transferAmounts, transferProblem,
  type DetailMode, type PartyDetails, type TransferKind,
} from "@/lib/investor-changes-model";

import { templateProblem, templateFeeStatus, transferTemplateText, type TransferTemplate } from "./transfer-template";
import { paperworkProblem, type TransferPaperwork } from "./transfer-paperwork";

const db = () => supabaseAdmin as any;
const nowIso = () => new Date().toISOString();
function fail(m: string): never { throw new Error(m); }
const must = <T,>(r: { data: T; error: any }, what: string): T => { if (r.error) fail(`${what} Please try again.`); return r.data; };

/** Approving, requesting and cancelling belong to Harmonious and the fund's own managers, not listed team members. */
async function changeActor(userId: string, offeringId: string) {
  const actor = await investorDeskActor(userId, offeringId);
  if (actor.viaTeam) fail("Only the fund manager or Harmonious can do this.");
  return actor;
}

async function investment(onboardingId: string) {
  const row = must(await db().from("investor_onboardings").select("*").eq("id", onboardingId).maybeSingle(), "Couldn't read that investor.") as any;
  if (!row) fail("That investor was not found.");
  return row;
}
const live = (row: any) => !row.removed_at && !row.merged_into_onboarding_id && !["declined", "cancelled"].includes(String(row.stage));
const amountsOf = (row: any) => ({ commitmentCents: row.commitment_amount_cents ?? null, requestedCents: row.requested_amount_cents ?? null, fundedCents: row.funded_amount_cents ?? 0 });

/** The details on file for one investment, from the investing party and its contact person. */
async function savedDetails(row: any): Promise<PartyDetails> {
  const [{ data: person }, { data: profile }] = await Promise.all([
    row.person_id ? db().from("persons").select("legal_first_name, legal_last_name, email, phone, address_line1, address_line2, city, region, postal_code, country").eq("id", row.person_id).maybeSingle() : { data: null },
    row.investment_profile_id ? db().from("investment_profiles").select("profile_type, legal_name, display_label, phone, address_line1, address_line2, city, region, postal_code, country, details").eq("id", row.investment_profile_id).maybeSingle() : { data: null },
  ]);
  const pick = (k: string) => String(profile?.[k] ?? "").trim() || String(person?.[k] ?? "").trim();
  return cleanDetails({
    type: profile ? formProfileType(profile.profile_type) : "individual",
    legalName: profile?.legal_name || profile?.display_label || `${person?.legal_first_name ?? ""} ${person?.legal_last_name ?? ""}`.trim(),
    firstName: person?.legal_first_name, lastName: person?.legal_last_name, signerTitle: profile?.details?.signer_title ?? profile?.details?.signerTitle ?? "",
    email: person?.email, phone: pick("phone"), addressLine1: pick("address_line1"), addressLine2: pick("address_line2"), city: pick("city"),
    region: pick("region"), postalCode: pick("postal_code"), country: pick("country"),
  });
}

async function namesFor(rows: any[]): Promise<Map<string, string>> {
  const profileIds = [...new Set(rows.map((r) => r.investment_profile_id).filter(Boolean))];
  const personIds = [...new Set(rows.map((r) => r.person_id).filter(Boolean))];
  const [{ data: profiles }, { data: people }] = await Promise.all([
    profileIds.length ? db().from("investment_profiles").select("id, legal_name, display_label").in("id", profileIds) : { data: [] },
    personIds.length ? db().from("persons").select("id, legal_first_name, legal_last_name, email").in("id", personIds) : { data: [] },
  ]);
  const pr = new Map(((profiles ?? []) as any[]).map((p) => [p.id, p.legal_name || p.display_label]));
  const pe = new Map(((people ?? []) as any[]).map((p) => [p.id, `${p.legal_first_name ?? ""} ${p.legal_last_name ?? ""}`.trim() || p.email]));
  return new Map(rows.map((r) => [String(r.id), String(pr.get(r.investment_profile_id) || pe.get(r.person_id) || "Investor")]));
}

/** Everything the fund's Transfers and signature requests panel shows. */
export async function fundInvestorChanges(userId: string, offeringId: string) {
  const actor = await changeActor(userId, offeringId);
  const [rows, transfers, requests, documents] = await Promise.all([
    db().from("investor_onboardings").select("id, person_id, investment_profile_id, stage, requested_amount_cents, commitment_amount_cents, funded_amount_cents, removed_at, merged_into_onboarding_id, is_test_investor")
      .eq("offering_id", offeringId).order("created_at", { ascending: true }).order("id").limit(1000),
    db().from("membership_transfers").select("*").eq("offering_id", offeringId).order("requested_at", { ascending: false }).order("id").limit(200),
    db().from("signature_update_requests").select("id, onboarding_id, offering_document_id, document_title, document_version, reason, details_mode, status, requested_by, requested_at, signature, signed_at, cancelled_at, cancel_reason")
      .eq("offering_id", offeringId).order("requested_at", { ascending: false }).order("id").limit(200),
    db().from("offering_documents").select("id, title, usage, requires_signature, active_version, current_version, document_category, doc_type").eq("offering_id", offeringId).is("removed_at", null).order("sort_order"),
  ]);
  const all = (must(rows, "Couldn't read this fund's investors.") ?? []) as any[];
  const names = await namesFor(all);
  const { loadReadinessInputs, transferRecipientVerification } = await import("@/lib/investor-onboarding.server");
  const pendingRecipients = all.filter((r) => ((transfers.data ?? []) as any[]).some((t) => t.status === "requested" && t.to_onboarding_id === r.id));
  const correctionRows = pendingRecipients.length ? must(await db().from("investor_record_suggestions").select("onboarding_id").in("onboarding_id", pendingRecipients.map(r => r.id)).eq("subject_table", "persons").in("status", ["open", "review_later"]).in("field", ["legal_first_name", "legal_last_name", "email"]), "Couldn't load new-holder corrections.") as any[] : [];
  const correctionIds = new Set(correctionRows.map(r => String(r.onboarding_id)));
  const inputs = pendingRecipients.length ? await loadReadinessInputs(pendingRecipients) : undefined;
  const verification = new Map(await Promise.all(pendingRecipients.map(async (r) => [String(r.id), await transferRecipientVerification(r, inputs)] as const)));

  return {
    fundName: String((await db().from("offerings").select("name").eq("id", offeringId).single()).data?.name ?? ""),
    isStaff: actor.isStaff,
    userId: actor.userId,
    investors: all.filter(live).map((r) => ({ onboardingId: String(r.id), name: names.get(String(r.id)) ?? "Investor", ...amountsOf(r), holdingCents: holdingCents(amountsOf(r)), isTestInvestor: r.is_test_investor === true })),
    documents: ((must(documents, "Couldn't read this fund's documents.") ?? []) as any[])
      .filter((d) => d.usage ? d.usage === "signature" : d.requires_signature)
      .map((d) => ({ id: String(d.id), title: String(d.title), version: (d.active_version ?? d.current_version ?? null) as number | null })),
    transfers: ((must(transfers, "Couldn't read this fund's transfers.") ?? []) as any[]).map((t) => ({
      id: String(t.id), fromOnboardingId: String(t.from_onboarding_id), toOnboardingId: t.to_onboarding_id ? String(t.to_onboarding_id) : null,
      fromName: names.get(String(t.from_onboarding_id)) ?? "Investor", toName: (t.to_onboarding_id && names.get(String(t.to_onboarding_id))) || partyName(cleanDetails(t.recipient_details)) || "New holder",
      kind: t.kind as TransferKind, commitmentCents: Number(t.commitment_cents), fundedCents: Number(t.funded_cents), effectiveDate: String(t.effective_date), reason: String(t.reason),
      detailsMode: (t.details_mode ?? null) as DetailMode | null, invitationSent: t.invitation_sent as boolean | null, status: String(t.status), requestedAt: String(t.requested_at),
      approvalProblem: t.status === "requested" ? (correctionIds.has(String(t.to_onboarding_id)) ? "Harmonious must review the new holder's personal corrections before approving this transfer." : verification.has(String(t.to_onboarding_id)) ? verification.get(String(t.to_onboarding_id)) ?? null : "Add and verify the new holder before approving this transfer.") : null,
      paperwork: t.recipient_details?.paperwork ? { documentId: String(t.recipient_details.paperwork.documentId), fileName: String(t.recipient_details.paperwork.fileName), requirements: t.recipient_details.paperwork.requirements as { label: string; source: string; answer: string }[] } : null,
      templateFee: t.paperwork_source === "template" ? { cents: Number(t.template_fee_cents), payer: String(t.template_fee_payer), status: templateFeeStatus("template", t.status) } : null,
      requestedByMe: t.requested_by === actor.userId, decidedAt: t.decided_at as string | null, decisionNote: t.decision_note as string | null, selfApproved: t.self_approved === true,
    })),
    signatureRequests: ((must(requests, "Couldn't read this fund's signature requests.") ?? []) as any[]).map((s) => ({
      id: String(s.id), onboardingId: String(s.onboarding_id), investorName: names.get(String(s.onboarding_id)) ?? "Investor", documentId: String(s.offering_document_id),
      documentTitle: String(s.document_title), reason: String(s.reason), detailsMode: s.details_mode as DetailMode, status: String(s.status), requestedAt: String(s.requested_at),
      signedAt: s.signed_at as string | null, signerName: (s.signature?.signerName ?? null) as string | null, cancelledAt: s.cancelled_at as string | null,
    })),
  };
}

/** The details on file for one investor, to open the form with. */
export async function investorSavedDetails(userId: string, onboardingId: string) {
  const row = await investment(onboardingId);
  await changeActor(userId, row.offering_id);
  return { details: await savedDetails(row), ...amountsOf(row), holdingCents: holdingCents(amountsOf(row)) };
}

/** Only investments the caller can already manage supply new-holder details. */
export async function transferHolderChoices(userId: string, offeringId: string, search: string) {
  const actor = await changeActor(userId, offeringId);
  const term = search.trim().replace(/[%,_().*]/g, "").slice(0, 120);
  if (term.length < 2) return { holders: [] };
  const matchedPeople = must(await db().from("persons").select("id", { count: "exact" }).or(`legal_first_name.ilike.*${term}*,legal_last_name.ilike.*${term}*,email.ilike.*${term}*`).order("id").limit(101), "Couldn't search saved holders.") as any[];
  const matchedProfiles = must(await db().from("investment_profiles").select("person_id", { count: "exact" }).ilike("legal_name", `%${term}%`).order("id").limit(101), "Couldn't search investing parties.") as any[];
  if (matchedPeople.length > 100 || matchedProfiles.length > 100) throw new Error("Narrow the holder search with a longer name or email.");
  const personIds = [...new Set([...matchedPeople.map(p => p.id), ...matchedProfiles.map(p => p.person_id)].filter(Boolean))];
  if (!personIds.length) return { holders: [] };
  const grants = actor.isStaff ? null : actor.managedOfferingIds;
  let query = db().from("investor_onboardings").select("id, offering_id, person_id, investment_profile_id, removed_at, merged_into_onboarding_id, stage").in("person_id", personIds).is("removed_at", null).is("merged_into_onboarding_id", null).order("id").limit(501);
  if (grants) query = query.in("offering_id", grants);
  const rows = must(await query, "Couldn't load saved holders.") as any[];
  if (rows.length > 500) throw new Error("Too many saved holders to list. Enter the new holder's details instead.");
  const names = await namesFor(rows);
  return { holders: rows.filter(live).map(row => ({ onboardingId: String(row.id), name: names.get(String(row.id)) ?? "Investor" })) };
}

/* ------------------------------------------------------------- transfers */

export async function requestTransfer(userId: string, input: {
  fromOnboardingId: string; kind: TransferKind; commitmentCents?: number | null | undefined; fundedCents?: number | null | undefined; effectiveDate: string; reason: string;
  toOnboardingId?: string | null | undefined; detailsMode?: DetailMode | null | undefined; details?: unknown; confirmedNew?: boolean | undefined; paperwork?: TransferPaperwork | undefined; holderOnboardingId?: string | undefined; paperworkSource?: "upload" | "template" | undefined; template?: TransferTemplate | undefined; templateEvidence?: string | undefined;
}) {
  const from = await investment(input.fromOnboardingId);
  const actor = await changeActor(userId, from.offering_id);
  const source = input.paperworkSource ?? "upload";
  const feeIssue = templateProblem(source, input.template); if (feeIssue) fail(feeIssue);
  if (source === "template" && (input.templateEvidence ?? "").trim().length < 3) fail("Record where the completed signed consent and required attachments are filed.");
  if (input.paperwork && source !== "template") {
    const issue = paperworkProblem(input.paperwork);
    if (issue) fail(issue);
    (await import("./transfer-paperwork.server")).transferPaperworkBytes(input.paperwork.file);
  }
  if (!live(from)) fail("This investor is no longer active in this fund.");
  const move = transferAmounts({ kind: input.kind, from: amountsOf(from), commitmentCents: input.commitmentCents ?? null, fundedCents: input.fundedCents ?? null });
  const open = must(await db().from("membership_transfers").select("id").eq("from_onboarding_id", from.id).eq("status", "requested").limit(1), "Couldn't check for an open transfer.") as any[];
  const problem = transferProblem({ kind: input.kind, from: amountsOf(from), ...move, effectiveDate: input.effectiveDate, reason: input.reason, fromOnboardingId: String(from.id), toOnboardingId: input.toOnboardingId ?? null, openTransfer: (open ?? []).length > 0 });
  if (problem) fail(problem);

  let toOnboardingId: string | null = null; let mode: DetailMode | null = null; let details: PartyDetails = EMPTY_DETAILS; let invitationSent: boolean | null = null;
  if (input.toOnboardingId) {
    const to = await investment(input.toOnboardingId);
    if (to.offering_id !== from.offering_id || !live(to)) fail("Choose an active investor in this fund to receive the transfer.");
    toOnboardingId = String(to.id);
    details = await savedDetails(to);
  } else {
    if (!isDetailMode(input.detailsMode)) fail("Choose how the new holder's details will be supplied.");
    mode = input.detailsMode;
    let holder: any = null;
    if (input.holderOnboardingId) {
      holder = await investment(input.holderOnboardingId);
      await changeActor(userId, holder.offering_id);
      if (!live(holder) || holder.id === from.id) fail("Choose a different active holder's record.");
    }
    const saved = holder ? await savedDetails(holder) : null;
    const entered = cleanDetails(input.details);
    details = mode === "saved" && saved ? saved : entered;
    const bad = detailsProblem(mode, "transfer", details, saved); if (bad) fail(bad);
    const samePerson = Boolean(holder?.person_id);
    const record = await import("@/lib/investor-record.server");
    const created = await record.createInvestor(userId, {
      offeringId: from.offering_id,
      ...(samePerson ? { personId: holder.person_id as string } : {}),
      ...(holder && mode === "saved" && holder.investment_profile_id ? { profileId: holder.investment_profile_id as string } : {}),
      confirmedNew: Boolean(input.confirmedNew),
      person: { firstName: details.firstName, lastName: details.lastName, email: details.email, ...(mode === "restart" ? {} : { phone: details.phone || null, addressLine1: details.addressLine1 || null, addressLine2: details.addressLine2 || null, city: details.city || null, region: details.region || null, postalCode: details.postalCode || null, country: details.country || null }) },
      profile: { type: details.type, legalName: details.type === "individual" ? null : details.legalName || null, ...(details.signerTitle ? { details: { signer_title: details.signerTitle } } : {}) },
      investment: {},
    });
    toOnboardingId = created.onboardingId;
    if (holder && saved && mode === "edited") {
      const personal = Object.fromEntries((["firstName", "lastName", "email", "phone"] as const).filter(k => details[k] !== saved[k]).map(k => [k, details[k]]));
      if (Object.keys(personal).length) await record.updateInvestorRecord(userId, { onboardingId: created.onboardingId, person: personal, personReviewOnly: true });
    }
    if (mode !== "saved" && mode !== "restart" && (details.addressLine1 || details.phone)) {
      // The investing party keeps its own address: saved through the same edit path as any other correction.
      await record.updateInvestorRecord(userId, { onboardingId: created.onboardingId, profile: { phone: details.phone || null, addressLine1: details.addressLine1 || null, addressLine2: details.addressLine2 || null, city: details.city || null, region: details.region || null, postalCode: details.postalCode || null, country: details.country || null } })
        .catch((e) => console.error("[membership-transfer] address not copied", (e as Error).message));
    }
    if (mode === "restart") {
      // The record is saved first; a failed email never loses it and can be sent again from the investor list.
      try {
        const engine = await import("@/lib/investor-onboarding.server");
        const { data: link } = await db().from("investor_onboardings").select("invitation_id").eq("id", created.onboardingId).maybeSingle();
        if (!link?.invitation_id) await engine.createPersonalLink(userId, created.onboardingId);
        invitationSent = Boolean((await engine.sendPersonalLink(userId, created.onboardingId)).emailSent);
      } catch (e) {
        console.error("[membership-transfer] invitation not sent", (e as Error).message);
        invitationSent = false;
      }
    }
  }

  let paperwork: any = null;
  if (source === "template") {
    const fund = must(await db().from("offerings").select("name").eq("id", from.offering_id).single(), "Couldn't read fund.") as any;
    const text = transferTemplateText({ fund: fund.name, from: partyName(await savedDetails(from)), to: partyName(details), kind: input.kind, ...move, date: input.effectiveDate, reason: input.reason });
    const bytes = await (await import("./record-pdf")).buildRecordPdf({ title: "Membership transfer", subtitle: fund.name, sections: [{ heading: "Prepared template", lines: text.split("\n\n") }], footer: "Draft only. Signed evidence and separate approval required." });
    let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
    const fileName = "harmonious-membership-transfer.pdf";
    const doc = await (await import("./investor-extras.server")).uploadDocFor(userId, { onboardingId: String(from.id), kind: "membership_transfer", fileName, contentType: "application/pdf", base64: btoa(binary) });
    paperwork = { documentId: doc.id, fileName, reviewed: true, requirements: [{ label: "Completed signed consent and required attachments", source: "Harmonious template", answer: input.templateEvidence }] };
  } else if (input.paperwork) {
    paperwork = { documentId: (await (await import("./investor-extras.server")).uploadDocFor(userId, { onboardingId: String(from.id), kind: "membership_transfer", ...input.paperwork.file, contentType: (await import("./transfer-paperwork.server")).transferPaperworkBytes(input.paperwork.file).contentType })).id, fileName: input.paperwork.file.fileName, reviewed: input.paperwork.reviewed, requirements: input.paperwork.requirements };
  }
  const { data: saved, error } = await db().from("membership_transfers").insert({
    paperwork_source: source, template_fee_cents: source === "template" ? 150000 : null, template_fee_payer: source === "template" ? input.template!.payer : null,
    offering_id: from.offering_id, from_onboarding_id: from.id, to_onboarding_id: toOnboardingId, kind: input.kind, commitment_cents: move.commitmentCents, funded_cents: move.fundedCents,
    effective_date: input.effectiveDate, reason: input.reason.trim().slice(0, 1000), recipient_source: input.toOnboardingId ? "existing" : "new", details_mode: mode,
    recipient_details: { ...details, ...(paperwork ? { paperwork } : {}) }, invitation_sent: invitationSent, requested_by: actor.userId,
  }).select("id").single();
  if (error) fail((error as any).code === "23505" ? "This investor already has a transfer waiting for approval." : "The transfer could not be saved. Please try again.");
  const role = actor.isStaff ? "harmonious" : "fund_manager";
  await db().from("investor_onboarding_events").insert([
    { onboarding_id: from.id, offering_id: from.offering_id, event: "membership_transfer_requested", subject_table: "membership_transfers", subject_id: saved.id, detail: { direction: "out", commitmentCents: move.commitmentCents, fundedCents: move.fundedCents, kind: input.kind }, actor_user_id: actor.userId, actor_role: role },
    { onboarding_id: toOnboardingId, offering_id: from.offering_id, event: "membership_transfer_requested", subject_table: "membership_transfers", subject_id: saved.id, detail: { direction: "in", commitmentCents: move.commitmentCents, fundedCents: move.fundedCents, kind: input.kind, detailsMode: mode }, actor_user_id: actor.userId, actor_role: role },
  ]);
  return { id: String(saved.id), toOnboardingId, invitationSent };
}

/** One approval completes the transfer. The person who asked may approve it as a separate step; that is logged. */
export async function decideTransfer(userId: string, input: { id: string; decision: "approve" | "cancel"; note?: string | null | undefined }) {
  const t = must(await db().from("membership_transfers").select("*").eq("id", input.id).maybeSingle(), "Couldn't read that transfer.") as any;
  if (!t) fail("That transfer was not found.");
  const actor = await changeActor(userId, t.offering_id);
  if (t.status !== "requested") fail("This transfer is no longer waiting for approval.");
  const role = actor.isStaff ? "harmonious" : "fund_manager";
  if (input.decision === "cancel") {
    const { data: done, error } = await db().from("membership_transfers").update({ status: "cancelled", decided_by: actor.userId, decided_at: nowIso(), decision_note: String(input.note ?? "").trim().slice(0, 1000) || null })
      .eq("id", t.id).eq("status", "requested").select("id");
    if (error || !(done ?? []).length) fail("This transfer is no longer waiting for approval.");
    await db().from("investor_onboarding_events").insert({ onboarding_id: t.from_onboarding_id, offering_id: t.offering_id, event: "membership_transfer_cancelled", subject_table: "membership_transfers", subject_id: t.id, detail: { note: input.note ?? null }, actor_user_id: actor.userId, actor_role: role });
    return { status: "cancelled" as const };
  }
  const corrections = t.to_onboarding_id ? must(await db().from("investor_record_suggestions").select("id").eq("onboarding_id", t.to_onboarding_id).eq("subject_table", "persons").in("status", ["open", "review_later"]).in("field", ["legal_first_name", "legal_last_name", "email"]).limit(1), "Couldn't check the new holder's corrections.") as any[] : [];
  if (corrections.length) fail("Harmonious must review the new holder's personal corrections before approving this transfer.");
  const paperworkIssue = paperworkProblem(t.recipient_details?.paperwork);
  if (paperworkIssue) fail(paperworkIssue);
  const before = await Promise.all([investment(t.from_onboarding_id), t.to_onboarding_id ? investment(t.to_onboarding_id) : null]);
  if (before[1] && (before[1].investor_user_id === actor.userId || before[0].investor_user_id === actor.userId)) fail("Another authorized person must approve a transfer of your own investment.");
  if (!before[1]) fail("Add and verify the new holder before approving this transfer.");
  const { transferRecipientVerification } = await import("@/lib/investor-onboarding.server");
  const verificationProblem = await transferRecipientVerification(before[1]);
  if (verificationProblem) fail(verificationProblem);
  const { data: outcome, error } = await db().rpc("complete_membership_transfer", { _transfer: t.id, _actor: actor.userId, _actor_role: role, _source: role, _note: input.note ?? null });
  if (error) fail(String((error as any).message || "The transfer could not be completed. Please try again."));
  // The changed commitment is also kept beside each investor's Subscription Agreement; the signed copies are untouched.
  try {
    const { recordCommitmentUpdate } = await import("@/lib/subscription-commitment.server");
    const after = await Promise.all([investment(t.from_onboarding_id), investment(t.to_onboarding_id)]);
    for (let i = 0; i < 2; i++) if (before[i] && after[i]) await recordCommitmentUpdate(db(), { before: before[i], after: after[i], reason: `Membership transfer: ${t.reason}`, actorUserId: actor.userId, source: "approved_edit" });
  } catch (e) { console.error("[membership-transfer] agreement note not saved", (e as Error).message); }
  await reconcileAfter([t.from_onboarding_id, t.to_onboarding_id], { actorUserId: actor.userId, trigger: "membership_transfer" }).catch((e) => console.error("[membership-transfer] readiness refresh", (e as Error).message));
  return { status: "completed" as const, outcome };
}

/* ---------------------------------------------------- updated signatures */

export async function requestSignatureUpdate(userId: string, input: { onboardingId: string; documentId: string; reason: string; detailsMode: DetailMode; details?: unknown }) {
  const row = await investment(input.onboardingId);
  const actor = await changeActor(userId, row.offering_id);
  if (!live(row)) fail("This investor is no longer active in this fund.");
  const doc = must(await db().from("offering_documents").select("id, offering_id, title, active_version, current_version, removed_at").eq("id", input.documentId).maybeSingle(), "Couldn't read that document.") as any;
  if (!doc || doc.offering_id !== row.offering_id || doc.removed_at) fail("Choose a current document of this fund.");
  const saved = await savedDetails(row);
  const mode = input.detailsMode;
  const details = mode === "saved" ? saved : mode === "restart" ? EMPTY_DETAILS : { ...cleanDetails(input.details), type: saved.type };
  const open = must(await db().from("signature_update_requests").select("id").eq("onboarding_id", row.id).eq("offering_document_id", doc.id).eq("status", "open").limit(1), "Couldn't check for an open request.") as any[];
  const problem = signatureRequestProblem({ documentId: doc.id, reason: input.reason, mode, details, openForDocument: (open ?? []).length > 0 });
  if (problem) fail(problem);
  const { data: created, error } = await db().from("signature_update_requests").insert({
    offering_id: row.offering_id, onboarding_id: row.id, offering_document_id: doc.id, document_title: doc.title, document_version: doc.active_version ?? doc.current_version ?? null,
    reason: input.reason.trim().slice(0, 1000), details_mode: mode, details, requested_by: actor.userId,
  }).select("id").single();
  if (error) fail((error as any).code === "23505" ? "An updated signature is already requested for this document." : "The request could not be saved. Please try again.");
  await db().from("investor_onboarding_events").insert({ onboarding_id: row.id, offering_id: row.offering_id, event: "signature_update_requested", subject_table: "signature_update_requests", subject_id: created.id, detail: { documentId: doc.id, documentTitle: doc.title, detailsMode: mode, changed: changedDetails(saved, details).map((c) => c.field) }, actor_user_id: actor.userId, actor_role: actor.isStaff ? "harmonious" : "fund_manager" });

  // Tell the investor. The request is saved either way and shows on their investment page.
  let emailed = false;
  if (saved.email) {
    try {
      const { data: offering } = await db().from("offerings").select("name").eq("id", row.offering_id).maybeSingle();
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      await sendTemplateEmail("investor-message", saved.email, {
        idempotencyKey: `signature-update:${created.id}`,
        templateData: {
          investorName: saved.firstName || partyName(saved) || "Investor", offeringName: offering?.name ?? "Your fund", subject: `Updated signature requested: ${doc.title}`,
          body: `An updated signature is needed on the ${doc.title} for ${offering?.name ?? "your fund"}.\n\nReason: ${input.reason.trim()}\n\nPlease sign in to Harmonious and open this investment. The request is at the top of the page. Your earlier signed copy stays on file.`,
        },
      });
      emailed = true;
    } catch (e) { console.error("[signature-update] email not sent", (e as Error).message); }
  }
  await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "signature_update_requested" });
  return { id: String(created.id), emailed };
}

export async function cancelSignatureUpdate(userId: string, input: { id: string; reason?: string | null | undefined }) {
  const r = must(await db().from("signature_update_requests").select("id, offering_id, onboarding_id, status").eq("id", input.id).maybeSingle(), "Couldn't read that request.") as any;
  if (!r) fail("That request was not found.");
  const actor = await changeActor(userId, r.offering_id);
  const { data: done, error } = await db().from("signature_update_requests").update({ status: "cancelled", cancelled_by: actor.userId, cancelled_at: nowIso(), cancel_reason: String(input.reason ?? "").trim().slice(0, 500) || null })
    .eq("id", r.id).eq("status", "open").select("id");
  if (error || !(done ?? []).length) fail("This request is already signed or cancelled.");
  await db().from("investor_onboarding_events").insert({ onboarding_id: r.onboarding_id, offering_id: r.offering_id, event: "signature_update_cancelled", subject_table: "signature_update_requests", subject_id: r.id, detail: {}, actor_user_id: actor.userId, actor_role: actor.isStaff ? "harmonious" : "fund_manager" });
  await reconcileAfter([r.onboarding_id], { actorUserId: actor.userId, trigger: "signature_update_cancelled" });
  return { ok: true };
}

/** Whether this person is the investor of that investment (their own account, never a manager or staff view). */
async function investorOf(userId: string, onboardingId: string) {
  const row = await investment(onboardingId);
  if (row.investor_user_id === userId) return row;
  if (row.person_id) {
    const { data: person } = await db().from("persons").select("user_id").eq("id", row.person_id).maybeSingle();
    if (person?.user_id === userId) return row;
  }
  return null;
}

/** Open requests on one investment: the investor sees and signs them; staff and that fund's managers see them read-only. */
export async function investmentSignatureUpdates(userId: string, onboardingId: string) {
  const mine = await investorOf(userId, onboardingId);
  const row = mine ?? await investment(onboardingId);
  if (!mine) {
    const actor = await onboardingActor(userId);
    if (!actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) return { canSign: false, requests: [] };
  }
  const rows = must(await db().from("signature_update_requests").select("id, offering_document_id, document_title, reason, details_mode, details, requested_at")
    .eq("onboarding_id", row.id).eq("status", "open").order("requested_at", { ascending: true }).order("id"), "Couldn't read signature requests.") as any[];
  const saved = (rows ?? []).length ? await savedDetails(row) : EMPTY_DETAILS;
  return {
    canSign: Boolean(mine),
    requests: ((rows ?? []) as any[]).map((r) => {
      const mode = r.details_mode as DetailMode;
      return {
        id: String(r.id), documentId: String(r.offering_document_id), documentTitle: String(r.document_title), reason: String(r.reason), detailsMode: mode, requestedAt: String(r.requested_at),
        details: mode === "restart" ? { ...EMPTY_DETAILS, type: saved.type } : cleanDetails(r.details),
        disclosures: signatureUpdateDisclosures(String(r.document_title)), disclosureVersion: SIGNATURE_UPDATE_DISCLOSURE_VERSION,
      };
    }),
  };
}

export async function signSignatureUpdate(userId: string, input: { id: string; signerName: string; agreed: boolean; disclosureVersion: number; details?: unknown }) {
  const r = must(await db().from("signature_update_requests").select("*").eq("id", input.id).maybeSingle(), "Couldn't read that request.") as any;
  if (!r) fail("That request was not found.");
  const row = await investorOf(userId, r.onboarding_id);
  if (!row) fail("Only the investor can sign this request, from their own account.");
  if (r.status !== "open") fail("This request is already signed or cancelled.");
  const problem = signatureUpdateProblem(input);
  if (problem) fail(problem);
  const mode = r.details_mode as DetailMode;
  const saved = await savedDetails(row);
  // Only an investor asked to start over supplies details here; otherwise they sign exactly what they were shown.
  const details = mode === "restart" ? { ...cleanDetails(input.details), type: saved.type } : cleanDetails(r.details);
  if (mode === "restart") {
    const bad = detailsProblem("entered", "signature", details);
    if (bad) fail(bad);
  }
  const signedAt = nowIso();
  const signature = {
    signerName: input.signerName.trim().slice(0, 120), signedAt, signedByUserId: userId, disclosureVersion: SIGNATURE_UPDATE_DISCLOSURE_VERSION,
    disclosures: signatureUpdateDisclosures(String(r.document_title)), documentId: r.offering_document_id, documentTitle: r.document_title, documentVersion: r.document_version,
    detailsText: stableDetailsText(details),
  };
  const { data: done, error } = await db().from("signature_update_requests").update({ status: "signed", signature, signed_details: details, signed_at: signedAt })
    .eq("id", r.id).eq("status", "open").select("id");
  if (error || !(done ?? []).length) fail("This request is already signed or cancelled.");
  await db().from("investor_onboarding_events").insert({ onboarding_id: row.id, offering_id: row.offering_id, event: "signature_update_signed", subject_table: "signature_update_requests", subject_id: r.id, detail: { documentId: r.offering_document_id, documentTitle: r.document_title, detailsMode: mode }, actor_user_id: userId, actor_role: "investor" });

  // Anything that differs from the record on file waits for review; the record is never rewritten by a signature.
  // Email and investor type are never changed this way: they keep their own protected correction paths.
  const COLUMNS: Record<string, { table: "persons" | "investment_profiles"; column: string }> = {
    firstName: { table: "persons", column: "legal_first_name" }, lastName: { table: "persons", column: "legal_last_name" },
    legalName: { table: "investment_profiles", column: "legal_name" }, phone: { table: "investment_profiles", column: "phone" },
    addressLine1: { table: "investment_profiles", column: "address_line1" }, addressLine2: { table: "investment_profiles", column: "address_line2" },
    city: { table: "investment_profiles", column: "city" }, region: { table: "investment_profiles", column: "region" },
    postalCode: { table: "investment_profiles", column: "postal_code" }, country: { table: "investment_profiles", column: "country" },
  };
  const suggestions = changedDetails(saved, details).flatMap((c) => {
    const target = COLUMNS[c.field];
    const id = target ? (target.table === "persons" ? row.person_id : row.investment_profile_id) : null;
    if (!target || !id || !c.to) return [];
    return [{ offering_id: row.offering_id, onboarding_id: row.id, subject_table: target.table, subject_id: id, field: target.column, current_value: c.from || null, proposed_value: c.to, source: "investor", source_ref: `signature_update:${r.id}`, proposed_by: userId }];
  });
  if (suggestions.length) {
    const { error: se } = await db().from("investor_record_suggestions").insert(suggestions);
    if (se) console.error("[signature-update] changes not queued for review", se.message);
  }
  await reconcileAfter([row.id], { actorUserId: userId, trigger: "signature_update_signed" });
  return { ok: true, signedAt, changesForReview: suggestions.length };
}

export async function readMembershipPaperwork(userId: string, input: { onboardingId: string; file: TransferPaperwork["file"] }) {
  const row = await investment(input.onboardingId);
  await changeActor(userId, row.offering_id);
  if (!live(row)) fail("This investor is no longer active in this fund.");
  const names = await namesFor([row]);
  return (await import("./transfer-paperwork.server")).readTransferPaperwork(input.file, names.get(String(row.id)) ?? "Investor");
}
