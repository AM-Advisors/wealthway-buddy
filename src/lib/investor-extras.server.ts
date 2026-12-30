/**
 * Investor onboarding extras: per-investment document uploads, fee acceptance and
 * fund updates. Server-only; every call re-checks that the caller owns the
 * investment (investor side) or can access the fund (manager/staff side).
 */
import { assertFund, db } from "@/lib/fund-tabs.server";
import { loadProfileDocumentEvidence } from "./profile-document-evidence.server";
import { profileDocumentRequirements } from "./profile-document-requirements";
import { investorFeeSummary } from "./investor-economics-model";

export const ONBOARDING_DOC_KINDS = [
  { value: "identification", label: "Government ID" },
  { value: "proof_of_address", label: "Proof of address" },
  { value: "accreditation_proof", label: "Accreditation proof (CPA/lawyer letter or statements)" },
  { value: "entity_formation", label: "Entity formation documents" },
  { value: "operating_agreement", label: "Operating agreement or trust agreement" },
  { value: "ownership_list", label: "Owner list (beneficial owners)" },
  { value: "tax_form", label: "Signed W-9 or W-8" },
] as const;
export type OnboardingDocKind = (typeof ONBOARDING_DOC_KINDS)[number]["value"];

const BUCKET = "investor-uploads";
const MAX_BYTES = 50 * 1024 * 1024;

async function ownOnboarding(userId: string, onboardingId: string) {
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, investor_user_id, application_id, investment_profile_id").eq("id", onboardingId).maybeSingle();
  if (!ob || ob.investor_user_id !== userId) throw new Error("This investment isn't available.");
  if (ob.investment_profile_id) {
    const { data: profile } = await d.from("investment_profiles").select("owner_user_id").eq("id", ob.investment_profile_id).maybeSingle();
    if (!profile || profile.owner_user_id !== userId) throw new Error("That investing profile isn't yours.");
  }
  return { d, ob };
}

export type OnboardingUpload = { id: string; fileName: string; kind: string; uploadedAt: string; status: string; note: string | null; canDelete: boolean };

export async function managerUploadReviews(userId: string, onboardingId: string) {
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, removed_at").eq("id", onboardingId).maybeSingle();
  if (!ob || ob.removed_at) throw new Error("This investment isn't available.");
  const { assertUploadReviewer, MANAGER_REVIEW_KINDS } = await import("./investor-upload-review.server");
  const actor = await assertUploadReviewer(userId, ob.offering_id);
  const { data, error } = await d.from("investor_documents").select("id, file_name, doc_kind, review_status, review_note, uploaded_at").eq("onboarding_id", ob.id).eq("offering_id", ob.offering_id).order("uploaded_at", { ascending: false });
  if (error) throw new Error("Documents could not be loaded.");
  // Anyone who may review this fund's uploads may also remove a copy that was uploaded by mistake.
  const canRemove = actor.isStaff || actor.offeringIds.includes(ob.offering_id);
  return (data ?? []).map((r: any) => ({ id: r.id as string, fileName: r.file_name as string, kind: r.doc_kind as string, status: r.review_status as string, note: r.review_note as string | null, canReview: r.review_status === "new" && (actor.isStaff || (MANAGER_REVIEW_KINDS as readonly string[]).includes(r.doc_kind)), canRemove }));
}

export async function managerUploadUrl(userId: string, onboardingId: string, id: string) {
  const { uploadReviewContext } = await import("./investor-upload-review.server");
  const { d, row } = await uploadReviewContext(userId, id);
  if (row.onboarding_id !== onboardingId) throw new Error("That file isn't part of this investment.");
  const { data, error } = await d.storage.from("investor-uploads").createSignedUrl(row.storage_path, 300);
  if (error || !data) throw new Error("The document could not be opened.");
  return { url: data.signedUrl as string };
}

export async function listUploads(userId: string, onboardingId: string): Promise<OnboardingUpload[]> {
  const { d, ob } = await ownOnboarding(userId, onboardingId);
  const data = await loadProfileDocumentEvidence(d, ob);
  return ((data ?? []) as any[]).map((r) => ({
    id: String(r.id), fileName: String(r.file_name), kind: String(r.doc_kind), uploadedAt: String(r.uploaded_at),
    status: String(r.review_status ?? "new"), note: r.review_note ?? null, canDelete: !r.investment_profile_id && (r.review_status ?? "new") === "new",
  }));
}

export async function profileUploadState(userId: string, onboardingId: string) {
  const { d, ob } = await ownOnboarding(userId, onboardingId);
  const rows = await listUploads(userId, onboardingId);
  if (!ob.investment_profile_id) return { profileId: null, profileName: null, requirements: [], rows };
  const { data: profile } = await d.from("investment_profiles").select("profile_type, display_label, legal_name").eq("id", ob.investment_profile_id).maybeSingle();
  const { onboardingDetail, offeringRequirements } = await import("./investor-onboarding.server");
  const [detail, rules] = await Promise.all([onboardingDetail(userId, onboardingId), offeringRequirements(ob.offering_id)]);
  return { profileId: ob.investment_profile_id as string, profileName: String(profile?.display_label ?? profile?.legal_name ?? "Investing profile"), rows,
    requirements: profileDocumentRequirements(profile?.profile_type ?? null, detail.requirements, rows, rules.accreditationMethod) };
}

export async function uploadDoc(userId: string, input: { onboardingId: string; kind: OnboardingDocKind; fileName: string; contentType: string; base64: string }) {
  const { d, ob } = await ownOnboarding(userId, input.onboardingId);
  if (!ob.investment_profile_id) throw new Error("Choose who is investing first.");
  const state = await profileUploadState(userId, input.onboardingId);
  if (!state.requirements.some((r) => r.kind === input.kind)) throw new Error("That document does not apply to this investing profile. Identity checks and tax forms use their dedicated steps.");
  const bytes = Buffer.from(input.base64, "base64");
  if (bytes.length === 0) throw new Error("That file is empty.");
  if (bytes.length > MAX_BYTES) throw new Error("Files can be up to 50 MB.");
  // The stored type comes from the file's own bytes, never the caller's claim.
  const { validateUpload, DOCUMENT_KINDS } = await import("./upload-validation");
  const { contentType } = validateUpload(new Uint8Array(bytes), input.fileName, { allowed: [...DOCUMENT_KINDS, "webp"], maxBytes: MAX_BYTES, label: "File" });
  const safe = input.fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const path = `${userId}/onboarding/${ob.id}/${crypto.randomUUID()}-${safe}`;
  const up = await d.storage.from(BUCKET).upload(path, bytes, { contentType });
  if (up.error) throw new Error("Couldn't save that file. Please try again.");
  const { error } = await d.from("investor_documents").insert({
    onboarding_id: ob.id, application_id: ob.application_id, offering_id: ob.offering_id, user_id: userId, investment_profile_id: ob.investment_profile_id,
    storage_path: path, file_name: safe, doc_kind: input.kind,
  });
  if (error) {
    await d.storage.from(BUCKET).remove([path]);
    throw new Error(error.message);
  }
  await d.from("investment_profile_events").insert({ profile_id: ob.investment_profile_id, actor_id: userId, event: "supporting_document_uploaded", detail: { kind: input.kind, onboarding_id: ob.id } });
  const { reconcileReadinessForSubjects } = await import("./investor-onboarding.server");
  await reconcileReadinessForSubjects({ investmentProfileId: ob.investment_profile_id }, "profile_document_uploaded");
  return { ok: true };
}

/**
 * Fund manager (own funds) or Harmonious uploads a document on the investor's
 * behalf. Never marks anything reviewed or verified; originals are kept.
 */
export async function uploadDocFor(userId: string, input: { onboardingId: string; kind: OnboardingDocKind | "membership_transfer"; fileName: string; contentType: string; base64: string }) {
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, investor_user_id, application_id, investment_profile_id, person_id, removed_at").eq("id", input.onboardingId).maybeSingle();
  if (!ob || ob.removed_at) throw new Error("This investment isn't available.");
  // Documents attached while adding: staff, this fund's managers, or a fund team member with "Manage investors".
  // Uploads never mark anything reviewed or verified.
  const { investorDeskActor } = await import("./investor-onboarding.server");
  const actor = await investorDeskActor(userId, ob.offering_id);
  if (!ob.investment_profile_id) throw new Error("Choose the investing profile first.");
  const bytes = Buffer.from(input.base64, "base64");
  if (bytes.length === 0) throw new Error("That file is empty.");
  if (bytes.length > MAX_BYTES) throw new Error("Files can be up to 50 MB.");
  const safe = input.fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const owner = ob.investor_user_id ?? userId;
  const path = `${owner}/onboarding/${ob.id}/${crypto.randomUUID()}-${safe}`;
  const up = await d.storage.from(BUCKET).upload(path, bytes, { contentType: input.contentType || "application/octet-stream" });
  if (up.error) throw new Error("Couldn't save that file. Please try again.");
  const role = actor.isStaff ? "harmonious" : "manager";
  const { data: inserted, error } = await d.from("investor_documents").insert({
    onboarding_id: ob.id, application_id: ob.application_id, offering_id: ob.offering_id, user_id: owner, investment_profile_id: ob.investment_profile_id,
    storage_path: path, file_name: safe, doc_kind: input.kind, uploaded_by: userId, uploaded_by_role: role,
    prepared_for_person_id: ob.investor_user_id ? null : ob.person_id,
  }).select("id").single();
  if (error || !inserted) { await d.storage.from(BUCKET).remove([path]); throw new Error(error?.message ?? "Couldn't save that file. Please try again."); }
  await d.from("investment_profile_events").insert({ profile_id: ob.investment_profile_id, actor_id: userId, event: "supporting_document_uploaded_on_behalf", detail: { kind: input.kind, onboarding_id: ob.id, role } });
  await d.from("investor_onboarding_events").insert({ onboarding_id: ob.id, offering_id: ob.offering_id, event: "document_uploaded_on_behalf", detail: { kind: input.kind }, actor_user_id: userId, actor_role: role });
  const { reconcileReadinessForSubjects } = await import("./investor-onboarding.server");
  await reconcileReadinessForSubjects({ investmentProfileId: ob.investment_profile_id }, "profile_document_uploaded").catch(() => null);
  return { ok: true, id: String(inserted.id) };
}

/** Only files Harmonious hasn't reviewed yet can be removed. */
export async function deleteDoc(userId: string, onboardingId: string, id: string) {
  const { d } = await ownOnboarding(userId, onboardingId);
  const { data: row } = await d.from("investor_documents").select("id, storage_path, review_status, user_id, onboarding_id, investment_profile_id").eq("id", id).maybeSingle();
  if (!row || row.user_id !== userId || row.onboarding_id !== onboardingId) throw new Error("That file isn't available.");
  if (row.investment_profile_id) throw new Error("Profile documents are kept for the record. Use Update to add a new version.");
  if ((row.review_status ?? "new") !== "new") throw new Error("Harmonious has already reviewed this file, so it can't be removed.");
  await d.from("investor_documents").delete().eq("id", id);
  await d.storage.from(BUCKET).remove([row.storage_path]);
  return { ok: true };
}

export type FeeStatus = {
  terms: null | { id: string; managementFeePct: number | null; basis: string | null; carryPct: number | null; hurdlePct: number | null; notes: string | null; source?: string };
  accepted: null | { at: string; name: string };
  sideLetters: string[];
};

async function activeTerms(d: any, offeringId: string) {
  const { data } = await d.from("fund_fee_terms").select("id, management_fee_pct, management_fee_basis, carry_pct, hurdle_pct, notes")
    .eq("offering_id", offeringId).eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as any;
}

async function investmentFeeSummary(d: any, ob: { id: string; offering_id: string }, t: any) {
  const { data: letters, error } = await d.from("side_letters")
    .select("id, offering_id, onboarding_id, status, effective_date, expiry_date, terms")
    .eq("offering_id", ob.offering_id).eq("onboarding_id", ob.id);
  if (error) throw new Error("Your side letter fees could not be loaded. Please try again.");
  const summary = investorFeeSummary({ fee: t.management_fee_pct, carry: t.carry_pct }, letters ?? [], { offeringId: ob.offering_id, onboardingId: ob.id });
  return { summary, letters: letters ?? [] };
}

/** Investor-facing side letter labels: plain status only, never storage paths; drafts hidden. */
export function investorSideLetterLabels(rows: { status?: string | null; document_reference?: string | null }[]): string[] {
  const shown = rows.filter((r) => !["proposed", "draft", "withdrawn", "terminated", "expired"].includes(String(r.status ?? "")));
  return [...new Set(shown.map((r) => `Side letter · ${String(r.status ?? "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}`))];
}

// Internal fee-term notes are staff-only and never returned to investors.
export async function feeStatus(userId: string, onboardingId: string): Promise<FeeStatus> {
  const { d, ob } = await ownOnboarding(userId, onboardingId);
  const t = await activeTerms(d, ob.offering_id);
  if (!t) return { terms: null, accepted: null, sideLetters: [] };
  const [{ data: acc }, { summary, letters }] = await Promise.all([
    d.from("investor_fee_acceptances").select("accepted_at, accepted_name").eq("onboarding_id", ob.id).eq("fee_terms_id", t.id).maybeSingle(),
    investmentFeeSummary(d, ob, t),
  ]);
  return {
    terms: { id: String(t.id), managementFeePct: summary.fee, basis: t.management_fee_basis, carryPct: summary.carry, hurdlePct: t.hurdle_pct, notes: null, source: summary.source },
    accepted: acc ? { at: String((acc as any).accepted_at), name: String((acc as any).accepted_name) } : null,
    sideLetters: investorSideLetterLabels(letters),
  };
}

export async function acceptFees(userId: string, onboardingId: string, termsId: string, name: string) {
  const { d, ob } = await ownOnboarding(userId, onboardingId);
  const t = await activeTerms(d, ob.offering_id);
  if (!t || String(t.id) !== termsId) throw new Error("The fund's fees changed. Please review the current fees.");
  const { summary } = await investmentFeeSummary(d, ob, t);
  const { error } = await d.from("investor_fee_acceptances").insert({
    onboarding_id: ob.id, offering_id: ob.offering_id, fee_terms_id: t.id, accepted_by: userId, accepted_name: name,
    terms: { management_fee_pct: summary.fee, management_fee_basis: t.management_fee_basis, carry_pct: summary.carry, hurdle_pct: t.hurdle_pct, notes: t.notes },
  });
  if (error && !String(error.message).includes("duplicate")) throw new Error(error.message);
  const { reconcileAfter } = await import("./investor-onboarding.server");
  await reconcileAfter([ob.id], { actorUserId: userId, trigger: "fees_accepted" });
  return { ok: true };
}

/** Throws unless the investor accepted the fund's current fees (no fees set = nothing to accept). */
export async function assertFeesAccepted(userId: string, onboardingId: string) {
  // Preparation is also available to staff and this fund's managers. Check
  // their existing access without pretending the preparer is the investor.
  const { assertOnboardingAccess } = await import("./investor-onboarding.server");
  const { row } = await assertOnboardingAccess(userId, onboardingId);
  if (row.removed_at) throw new Error("This investment isn't available.");
  const d = await db();
  const terms = await activeTerms(d, row.offering_id);
  if (!terms) return;
  const { data: accepted, error } = await d.from("investor_fee_acceptances").select("id")
    .eq("onboarding_id", row.id).eq("fee_terms_id", terms.id).maybeSingle();
  if (error) throw new Error("We couldn't check fee acceptance. Please try again.");
  if (!accepted) throw new Error("The investor must review and accept the fund's current fees before signing.");
}

export type UpdateAttachment = { file: { name: string; url: string | null } | null; asset: { name: string; assetClass: string | null } | null };
export type InvestorUpdate = { id: string; fundId: string; fundName: string; title: string; body: string; postedAt: string } & UpdateAttachment;

/** Resolve attached fund files (fresh signed URL) and assets (name only — no cost/valuation shared). */
async function attachments(d: any, rows: any[]): Promise<Map<string, UpdateAttachment>> {
  const fileIds = [...new Set(rows.map((r) => r.file_id).filter(Boolean))];
  const assetIds = [...new Set(rows.map((r) => r.asset_id).filter(Boolean))];
  const [{ data: files }, { data: assets }] = await Promise.all([
    fileIds.length ? d.from("fund_files").select("id, title, file_name, storage_path, deleted_at").in("id", fileIds) : Promise.resolve({ data: [] }),
    assetIds.length ? d.from("portfolio_assets").select("id, asset_name, issuer_name, asset_class").in("id", assetIds) : Promise.resolve({ data: [] }),
  ]);
  const fm = new Map<string, { name: string; url: string | null }>();
  for (const f of (files ?? []) as any[]) {
    if (f.deleted_at) continue;
    const url = f.storage_path ? (await d.storage.from("manager-uploads").createSignedUrl(f.storage_path, 600)).data?.signedUrl ?? null : null;
    fm.set(String(f.id), { name: String(f.title || f.file_name), url });
  }
  const am = new Map(((assets ?? []) as any[]).map((a) => [String(a.id), { name: String(a.asset_name || a.issuer_name || "Asset"), assetClass: a.asset_class ?? null }]));
  return new Map(rows.map((r) => [String(r.id), { file: r.file_id ? fm.get(String(r.file_id)) ?? null : null, asset: r.asset_id ? am.get(String(r.asset_id)) ?? null : null }]));
}
export type InvestorFundLinks = { fundId: string; fundName: string; hasDealRoom: boolean };

export async function myUpdates(userId: string): Promise<{ updates: InvestorUpdate[]; funds: InvestorFundLinks[] }> {
  const d = await db();
  const { data: obs } = await d.from("investor_onboardings").select("offering_id").eq("investor_user_id", userId);
  const ids = Array.from(new Set(((obs ?? []) as any[]).map((o) => String(o.offering_id))));
  if (!ids.length) return { updates: [], funds: [] };
  const [{ data: ups }, { data: funds }, { data: rooms }] = await Promise.all([
    d.from("fund_investor_updates").select("id, offering_id, title, body, posted_at, file_id, asset_id").in("offering_id", ids).is("removed_at", null).order("posted_at", { ascending: false }).limit(30),
    d.from("offerings").select("id, name").in("id", ids),
    d.from("diligence_rooms").select("offering_id").in("offering_id", ids),
  ]);
  const names = new Map(((funds ?? []) as any[]).map((f) => [String(f.id), String(f.name)]));
  const roomSet = new Set(((rooms ?? []) as any[]).map((r) => String(r.offering_id)));
  const att = await attachments(d, (ups ?? []) as any[]);
  return {
    updates: ((ups ?? []) as any[]).map((u) => ({ ...att.get(String(u.id))!, id: String(u.id), fundId: String(u.offering_id), fundName: names.get(String(u.offering_id)) ?? "Fund", title: String(u.title), body: String(u.body), postedAt: String(u.posted_at) })),
    funds: ids.map((id) => ({ fundId: id, fundName: names.get(id) ?? "Fund", hasDealRoom: roomSet.has(id) })),
  };
}

export type FundUpdateRow = { id: string; title: string; body: string; postedAt: string } & UpdateAttachment;

export async function fundUpdates(userId: string, fundId: string): Promise<FundUpdateRow[]> {
  await assertFund(userId, fundId);
  const d = await db();
  const { data } = await d.from("fund_investor_updates").select("id, title, body, posted_at, file_id, asset_id").eq("offering_id", fundId).is("removed_at", null).order("posted_at", { ascending: false });
  const att = await attachments(d, (data ?? []) as any[]);
  return ((data ?? []) as any[]).map((u) => ({ ...att.get(String(u.id))!, id: String(u.id), title: String(u.title), body: String(u.body), postedAt: String(u.posted_at) }));
}

export async function postUpdate(userId: string, fundId: string, title: string, body: string, fileId?: string | null, assetId?: string | null) {
  await assertFund(userId, fundId);
  const d = await db();
  // Attachments must belong to this same fund.
  if (fileId) { const { data } = await d.from("fund_files").select("id").eq("id", fileId).eq("offering_id", fundId).is("deleted_at", null).maybeSingle(); if (!data) throw new Error("That document isn't part of this fund."); }
  if (assetId) { const { data } = await d.from("portfolio_assets").select("id").eq("id", assetId).eq("offering_id", fundId).maybeSingle(); if (!data) throw new Error("That asset isn't part of this fund."); }
  const { error } = await d.from("fund_investor_updates").insert({ offering_id: fundId, title, body, posted_by: userId, file_id: fileId ?? null, asset_id: assetId ?? null });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function removeUpdate(userId: string, fundId: string, id: string) {
  await assertFund(userId, fundId);
  await (await db()).from("fund_investor_updates").update({ removed_at: new Date().toISOString(), removed_by: userId }).eq("id", id).eq("offering_id", fundId);
  return { ok: true };
}

/** Fund documents and assets a manager may reference in an update. */
export async function updateAttachmentOptions(userId: string, fundId: string) {
  await assertFund(userId, fundId);
  const d = await db();
  const [{ data: files }, { data: assets }] = await Promise.all([
    d.from("fund_files").select("id, title, file_name").eq("offering_id", fundId).is("deleted_at", null).not("storage_path", "is", null).order("created_at", { ascending: false }),
    d.from("portfolio_assets").select("id, asset_name, issuer_name").eq("offering_id", fundId).order("acquisition_date", { ascending: false }),
  ]);
  return {
    files: ((files ?? []) as any[]).map((f) => ({ id: String(f.id), name: String(f.title || f.file_name) })),
    assets: ((assets ?? []) as any[]).map((a) => ({ id: String(a.id), name: String(a.asset_name || a.issuer_name || "Asset") })),
  };
}
