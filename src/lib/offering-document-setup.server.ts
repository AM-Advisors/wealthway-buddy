import { canonicalExecutionStatus } from "@/lib/document-execution-status";
/**
 * Offering Documents in Fund Setup. Staff configure; managers of the exact fund
 * read; investors see only documents that apply to their own Investment.
 * No provider calls here - signing still runs through the existing Box flow.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { setupActor, forbid } from "@/lib/fund-setup.server";
import {
  DOCUMENT_CATEGORY_LABELS,
  documentApplies,
  toOfferingExecutionState,
  investorDocumentAction,
  closedInvestmentDocumentAction,
  offeringDocumentsSetupStatus,
  signingConfigErrors,
  signingStatusForNewVersion,
  versionChangeImpact,
  versionState,
  appliedVersionFor,
  retainedDocumentCompletion,
  resignTargets,
  rolloutCounts,
  requiresDocumentApproval,
  type RolloutScope,
  type Applicability,
  type DocumentCategory,
  type DocumentUsage,
  type SigningConfig,
} from "@/lib/offering-document-model";

const db = () => supabaseAdmin as any;
const now = () => new Date().toISOString();

async function assertRead(userId: string, offeringId: string) {
  const a = await setupActor(userId);
  if (!a.isStaff && !a.offeringIds.includes(offeringId)) await (await import("./fund-routine-access.server")).assertRoutineFund(db(), userId, offeringId);
  return a;
}
async function assertStaff(userId: string, offeringId: string) {
  const a = await assertRead(userId, offeringId);
  // Self-serve (user decision Oct 2026): the fund's own managers configure and approve their documents.
  return a;
}
async function docRow(documentId: string) {
  const { data } = await db().from("offering_documents").select("*").eq("id", documentId).maybeSingle();
  if (!data) throw new Error("That document was not found.");
  return data;
}
/** Provenance is version-specific: a later upload never inherits the template exemption. */
export async function approvedTemplateVersions(offeringId: string): Promise<Set<string>> {
  const { data: uses, error } = await db().from("document_template_uses").select("offering_document_id, fund_version, template_id, template_version").eq("offering_id", offeringId);
  if (error) throw new Error(error.message);
  const ids = [...new Set((uses ?? []).map((u: any) => u.template_id))];
  if (!ids.length) return new Set();
  const { data: versions, error: versionError } = await db().from("document_template_versions").select("template_id, version, status").in("template_id", ids).eq("status", "approved");
  if (versionError) throw new Error(versionError.message);
  const { data: guarded, error: guardedError } = await db().from("offering_document_versions").select("offering_document_id, version").eq("offering_id", offeringId).not("self_serve_review_state", "is", null);
  if (guardedError) throw new Error("Could not check document review requirements.");
  const guardedKeys = new Set((guarded ?? []).map((v: any) => `${v.offering_document_id}:${v.version}`));
  return new Set((uses ?? []).filter((u: any) => !guardedKeys.has(`${u.offering_document_id}:${u.fund_version}`) && (versions ?? []).some((v: any) => v.template_id === u.template_id && v.version === u.template_version)).map((u: any) => `${u.offering_document_id}:${u.fund_version}`));
}
async function assertTemplateEditor(userId: string, d: any, version?: number) {
  void version; // self-serve: any version of the manager's own fund
  const actor = await setupActor(userId);
  if (!actor.isStaff && !actor.offeringIds.includes(d.offering_id)) forbid("the fund manager must configure signing or release investor versions.");
  return actor;
}
async function event(offeringId: string, documentId: string | null, version: number | null, ev: string, actor: string, detail: Record<string, unknown> = {}) {
  await db().from("offering_document_events").insert({ offering_id: offeringId, offering_document_id: documentId, version, event: ev, actor_user_id: actor, detail });
}

export async function listSetupDocuments(userId: string, offeringId: string) {
  const actor = await assertRead(userId, offeringId);
  const [{ data: docs }, { data: versions }] = await Promise.all([
    db().from("offering_documents").select("id, title, doc_type, document_category, usage, applicability, active_version, current_version, requires_signature, signing_mode, countersigner_user_id").eq("offering_id", offeringId).is("removed_at", null).order("sort_order"),
    db().from("offering_document_versions").select("*").eq("offering_id", offeringId).order("version", { ascending: false }),
  ]);
  // Placed signature spots are what the signing send gate checks (box-sign.functions.ts); read them so this screen shows the same answer.
  const docIds = ((docs ?? []) as any[]).map((d) => d.id);
  const { data: placedBlocks, error: blocksError } = docIds.length
    ? await db().from("offering_document_signature_blocks").select("offering_document_id, signer_role, block_type").in("offering_document_id", docIds)
    : { data: [], error: null };
  if (blocksError) throw new Error("Could not check signature spots.");
  const { signingConfigComplete } = await import("@/lib/fund-onboarding-model");
  const { primaryFundCountersigner } = await import("@/lib/fund-countersigner.server");
  const primaryCountersigner = await primaryFundCountersigner(offeringId);
  const sealed = await (await import("./sealed-records.server")).sealedIds(db(), "offering_document_versions");
  const vs = ((versions ?? []) as any[]).filter((v) => !sealed.has(v.id));
  const templates = await approvedTemplateVersions(offeringId);
  const list = ((docs ?? []) as any[]).map((d) => {
    const own = vs.filter((v) => v.offering_document_id === d.id);
    const view = own.map((v) => ({
      version: v.version,
      fileName: v.file_name,
      source: v.source,
      uploadedAt: v.created_at,
      effectiveDate: v.effective_date,
      approval: v.approval_status,
      reviewState: v.self_serve_review_state ?? null,
      canReview: v.self_serve_review_state === "pending",
      reviewNote: v.self_serve_review_note ?? null,
      generationIssues: (v.generation_issues ?? []) as string[],
      approvedTemplate: templates.has(`${d.id}:${v.version}`),
      signingStatus: v.signing_config_status,
      signingConfig: (v.signing_config ?? null) as SigningConfig | null,
      state: versionState({ approval: v.approval_status, usage: d.usage, signingStatus: v.signing_config_status, approvedTemplate: templates.has(`${d.id}:${v.version}`) }),
      isActive: d.active_version === v.version,
      rolloutScope: (v.rollout_scope ?? null) as RolloutScope | null,
      targetOnboardingId: (v.target_onboarding_id ?? null) as string | null,
    }));
    return {
      id: d.id,
      canConfigureTemplate: actor.isStaff || actor.offeringIds.includes(offeringId),
      title: d.title,
      category: d.document_category as DocumentCategory | null,
      usage: d.usage as DocumentUsage | null,
      applicability: (d.applicability ?? {}) as Applicability,
      activeVersion: d.active_version as number | null,
      versions: view,
      placement: signingConfigComplete({
        mode: (d.signing_mode ?? "investor_only") as "investor_only" | "dual",
        countersignerUserId: d.countersigner_user_id ?? null,
        hasPrimarySignatory: Boolean(primaryCountersigner),
        blocks: ((placedBlocks ?? []) as any[]).filter((b) => b.offering_document_id === d.id),
      }),
    };
  });
  const status = offeringDocumentsSetupStatus(
    list.map((d) => ({
      category: d.category,
      usage: d.usage,
      activeState: d.versions.find((v) => v.isActive)?.state ?? null,
      latestState: d.versions[0]?.state ?? null,
    })),
  );
  const { data: o } = await db().from("offerings").select("fund_signatory_person_id, has_multiple_classes").eq("id", offeringId).maybeSingle();
  const [{ data: resign }, { data: requests }] = await Promise.all([
    db().from("offering_document_resign_items").select("id, offering_document_id, onboarding_id, from_version, to_version, status").eq("offering_id", offeringId).eq("status", "open"),
    db().from("offering_document_change_requests").select("id, offering_document_id, file_name, rollout_scope, note, status, requested_by, requested_at, decision_note").eq("offering_id", offeringId).order("requested_at", { ascending: false }).limit(50),
  ]);
  const withUsage = await Promise.all(
    list.map(async (d) => {
      const inv = d.activeVersion != null || d.versions.length ? await investmentsForDocument(offeringId, d.id) : [];
      const signedByVersion: Record<number, number> = {};
      for (const i of inv) if (i.execution === "fully_executed" && i.executedVersion != null) signedByVersion[i.executedVersion] = (signedByVersion[i.executedVersion] ?? 0) + 1;
      return {
        ...d,
        usageCounts: {
          signedByVersion,
          waiting: inv.filter((i) => ["sent", "partially_signed", "awaiting_countersignature"].includes(i.execution)).length,
          notSent: inv.filter((i) => i.execution === "not_sent").length,
          individual: d.versions.filter((v) => v.rolloutScope === "single").length,
        },
        resignOpen: ((resign ?? []) as any[]).filter((r) => r.offering_document_id === d.id).map((r) => ({ id: r.id as string, onboardingId: r.onboarding_id as string, from: r.from_version as number | null, to: r.to_version as number })),
        changeRequests: ((requests ?? []) as any[]).filter((r) => r.offering_document_id === d.id).map((r) => ({
          id: r.id as string, fileName: r.file_name as string, scope: r.rollout_scope as RolloutScope, note: r.note as string | null, status: r.status as string,
          requestedAt: r.requested_at as string, decisionNote: r.decision_note as string | null, mine: r.requested_by === userId,
        })),
      };
    }),
  );
  return { canEdit: true, canRelease: actor.isStaff || actor.offeringIds.includes(offeringId), documents: withUsage, status, hasFundSignatory: !!o?.fund_signatory_person_id, hasMultipleClasses: !!o?.has_multiple_classes };
}

export async function createSetupDocument(userId: string, input: { offeringId: string; category: DocumentCategory; title?: string | null | undefined }) {
  await assertStaff(userId, input.offeringId);
  return createSetupDocumentRow(userId, input);
}

async function createSetupDocumentRow(userId: string, input: { offeringId: string; category: DocumentCategory; title?: string | null | undefined }) {
  const { documentTitleFor } = await import("@/lib/offering-document-model");
  const title = documentTitleFor(input.category, input.title);
  if (!title) throw new Error("Give the document a clear name (up to 200 characters).");
  if (input.category !== "other") {
    const { data: existing } = await db().from("offering_documents").select("id").eq("offering_id", input.offeringId).eq("document_category", input.category).maybeSingle();
    if (existing) return { id: existing.id };
  }
  const { data, error } = await db()
    .from("offering_documents")
    .insert({ offering_id: input.offeringId, title, doc_type: input.category, document_category: input.category, body: "", requires_signature: false, investor_required: true })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await event(input.offeringId, data.id, null, "document_created", userId, { category: input.category });
  return { id: data.id };
}

/** Renames a fund document's label only; type, versions, approvals and signed copies are untouched. Logged. */
export async function renameSetupDocument(userId: string, input: { documentId: string; title: string; expectedTitle: string }) {
  const d = await docRow(input.documentId);
  if (d.removed_at) throw new Error("That document was removed.");
  await assertStaff(userId, d.offering_id);
  const t = input.title.trim().replace(/\s+/g, " ");
  if (!t || t.length > 200) throw new Error("Give the document a clear name (up to 200 characters).");
  if (t === d.title) return { id: d.id, title: t };
  const { data, error } = await db().from("offering_documents").update({ title: t }).eq("id", d.id).eq("title", input.expectedTitle).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Someone else renamed this document. Refresh and try again.");
  await event(d.offering_id, d.id, null, "document_renamed", userId, { from: d.title, to: t });
  return { id: d.id, title: t };
}

/** Every upload appends a new version; nothing is overwritten. */
export async function uploadDocumentVersion(userId: string, input: { documentId: string; filePath: string; fileName: string; fileSizeBytes: number; effectiveDate?: string | null | undefined; selfServeGenerated?: boolean; generationIssues?: string[] }) {
  const d = await docRow(input.documentId);
  await assertStaff(userId, d.offering_id);
  return appendDocumentVersion(userId, d, input);
}

async function appendDocumentVersion(userId: string, d: any, input: { filePath: string; fileName: string; fileSizeBytes: number; effectiveDate?: string | null | undefined; selfServeGenerated?: boolean; generationIssues?: string[]; notifyReview?: boolean }) {
  if (!input.filePath.startsWith(`${d.offering_id}/`)) throw new Error("That file does not belong to this fund.");
  const { data: latest } = await db().from("offering_document_versions").select("version, signing_config, self_serve_review_state").eq("offering_document_id", d.id).order("version", { ascending: false }).limit(1).maybeSingle();
  const version = Number(latest?.version ?? 0) + 1;
  const { error } = await db().from("offering_document_versions").insert({
    offering_document_id: d.id,
    offering_id: d.offering_id,
    version,
    file_name: input.fileName,
    file_path: input.filePath,
    file_size_bytes: input.fileSizeBytes,
    source: "upload",
    created_by: userId,
    effective_date: input.effectiveDate || null,
    approval_status: "uploaded_review_required",
    self_serve_review_state: input.selfServeGenerated || latest?.self_serve_review_state ? "pending" : null,
    generation_issues: input.generationIssues ?? [],
    signing_config: null,
    signing_config_status: signingStatusForNewVersion(latest?.signing_config ?? null),
  });
  if (error) throw new Error(error.message);
  // The active version (and the file investors see) only changes on explicit activation.
  await db().from("offering_documents").update({ current_version: version, file_updated_at: now() }).eq("id", d.id);
  await event(d.offering_id, d.id, version, "version_uploaded", userId, { fileName: input.fileName });
  const { data: savedVersion } = await db().from("offering_document_versions").select("id").eq("offering_document_id", d.id).eq("version", version).maybeSingle();
  if (savedVersion && input.notifyReview !== false) await (await import("./fund-review-notify.server")).notifyFundReview("document", savedVersion.id);
  return { version };
}

/**
 * Fund-wide, read-only document for every investor (valuation report, investor update),
 * added by that fund's manager or Harmonious from Send to investors. It is one canonical
 * Offering Document: never required for onboarding, never signed, and put in use with the
 * same self-serve approval and legal-name gate as any upload. Sending stays a separate step.
 */
export async function addFundWideReferenceDocument(userId: string, input: { offeringId: string; docType: "valuation_report" | "investor_update" | "other"; title: string; filePath: string; fileName: string; fileSizeBytes: number; effectiveDate?: string | null | undefined }) {
  const actor = await setupActor(userId);
  if (!actor.isStaff && !actor.offeringIds.includes(input.offeringId)) forbid("you do not manage that fund.");
  const title = input.title.trim().replace(/\s+/g, " ");
  if (!title || title.length > 200) throw new Error("Give the document a clear name (up to 200 characters).");
  if (!input.filePath.startsWith(`${input.offeringId}/`)) throw new Error("That file does not belong to this fund.");
  await (await import("@/lib/legal-name-gate.server")).assertLegalName({ offeringId: input.offeringId }, "offering_document_approval");
  const { data: d, error } = await db().from("offering_documents")
    .insert({ offering_id: input.offeringId, title, doc_type: input.docType, document_category: "other", body: "", requires_signature: false, investor_required: false, usage: "reference", applicability: { profileTypes: [], classKeys: [] } })
    .select("*").single();
  if (error || !d) throw new Error(error?.message ?? "The document couldn't be added.");
  await event(input.offeringId, d.id, null, "document_created", userId, { category: "other", docType: input.docType, via: "send_to_investors" });
  try {
    const { version } = await appendDocumentVersion(userId, d, { filePath: input.filePath, fileName: input.fileName, fileSizeBytes: input.fileSizeBytes, effectiveDate: input.effectiveDate ?? null, notifyReview: false });
    await activateDocumentVersion(userId, { documentId: d.id, version });
    return { documentId: d.id as string, version };
  } catch (e) {
    // Never leave a half-added document in the fund's list; the row is kept, marked removed.
    await db().from("offering_documents").update({ removed_at: now(), removed_by: userId, removed_reason: "Could not be put in use when added" }).eq("id", d.id);
    throw e;
  }
}

async function versionRow(documentId: string, version: number) {
  const { data } = await db().from("offering_document_versions").select("*").eq("offering_document_id", documentId).eq("version", version).maybeSingle();
  if (!data) throw new Error("That version was not found.");
  return data;
}

async function assertNoLeftoverBlanks(d: { document_category?: string | null }, v: { file_path?: string | null }) {
  if (!v.file_path) return;
  const { data: blob } = await db().storage.from("offering-files").download(v.file_path);
  if (!blob) return;
  const { docxText, leftoverBlanks, leftoverBlanksError } = await import("./document-blanks");
  const text = await docxText(new Uint8Array(await blob.arrayBuffer()));
  const err = text == null ? null : leftoverBlanksError(leftoverBlanks(text, d.document_category));
  if (err) throw new Error(err);
}

export async function approveDocumentVersion(userId: string, input: { documentId: string; version: number }) {
  const d = await docRow(input.documentId);
  await assertStaff(userId, d.offering_id);
  const v = await versionRow(d.id, input.version);
  if (v.self_serve_review_state) return reviewGeneratedDocument(userId, { ...input, decision: "approve" });
  if (v.approval_status !== "uploaded_review_required") throw new Error("Only a version awaiting review can be approved.");
  await assertNoLeftoverBlanks(d, v);
  await (await import("@/lib/legal-name-gate.server")).assertLegalName({ offeringId: d.offering_id }, "offering_document_approval");
  const { data: saved, error } = await db().from("offering_document_versions").update({ approval_status: "approved", approved_by: userId, approved_at: now() }).eq("id", v.id).eq("approval_status", "uploaded_review_required").select("id").maybeSingle();
  if (error || !saved) throw new Error("Document approval could not be saved. Please refresh and try again.");
  await event(d.offering_id, d.id, v.version, "version_approved", userId);
  return { ok: true };
}

export async function reviewGeneratedDocument(userId: string, input: { documentId: string; version: number; decision: "approve" | "return"; note?: string | null | undefined }) {
  const d = await docRow(input.documentId);
  await assertRead(userId, d.offering_id);
  const v = await versionRow(d.id, input.version);
  const { generatedDocumentReviewError } = await import("./fund-document-generation-policy");
  const validation = generatedDocumentReviewError({ ...v, generation_issues: input.decision === "return" ? [] : v.generation_issues }, userId, d.current_version);
  if (validation) throw new Error(validation);
  if (input.decision === "return" && !input.note?.trim()) throw new Error("Give a reason for returning this draft.");
  if (input.decision === "approve") await assertNoLeftoverBlanks(d, v);
  if (input.decision === "approve") await (await import("./legal-name-gate.server")).assertLegalName({ offeringId: d.offering_id }, "offering_document_approval");
  const { data: saved, error } = await db().from("offering_document_versions").update({ self_serve_review_state: input.decision === "approve" ? "approved" : "returned", self_serve_review_note: input.note?.trim() || null, approval_status: input.decision === "approve" ? "approved" : "uploaded_review_required", approved_by: userId, approved_at: now() }).eq("id", v.id).eq("self_serve_review_state", "pending").select("id").maybeSingle();
  if (error || !saved) throw new Error(error?.message || "The draft changed. Refresh before reviewing.");
  return { ok: true };
}

export async function setDocumentUsage(userId: string, input: { documentId: string; usage: DocumentUsage; applicability: Applicability }) {
  const d = await docRow(input.documentId);
  const actor = await assertRead(userId, d.offering_id);
  if (!actor.isStaff && !(await import("@/lib/self-serve.server")).selfServeAllows(userId, d.offering_id, "template_documents")) await assertTemplateEditor(userId, d);
  await db()
    .from("offering_documents")
    .update({ usage: input.usage, applicability: input.applicability, requires_signature: input.usage === "signature" })
    .eq("id", d.id);
  await event(d.offering_id, d.id, null, "usage_changed", userId, { from: d.usage, to: input.usage, applicability: input.applicability });
  return { ok: true };
}

export async function saveSigningConfig(userId: string, input: { documentId: string; version: number; config: SigningConfig; confirm: boolean }) {
  const d = await docRow(input.documentId);
  await assertTemplateEditor(userId, d, input.version);
  if (d.usage !== "signature") throw new Error("Set the document to Signature Required first.");
  const v = await versionRow(d.id, input.version);
  if (v.approval_status === "superseded") throw new Error("A superseded version can't be configured.");
  const { data: o } = await db().from("offerings").select("fund_signatory_person_id").eq("id", d.offering_id).maybeSingle();
  const errors = signingConfigErrors(input.config, { hasFundSignatory: !!o?.fund_signatory_person_id });
  if (errors.length) throw new Error(errors[0]);
  await db()
    .from("offering_document_versions")
    .update({
      signing_config: input.config,
      signing_config_status: input.confirm ? "confirmed" : "needs_review",
      signing_config_confirmed_by: input.confirm ? userId : null,
      signing_config_confirmed_at: input.confirm ? now() : null,
    })
    .eq("id", v.id);
  // Keep the existing signing flow on the explicit account when one exists;
  // otherwise a blank value means "use the active primary Fund Signatory".
  if (input.confirm && input.config.signers.some((s) => s.role === "fund_signatory") && o?.fund_signatory_person_id) {
    const { data: p } = await db().from("persons").select("user_id").eq("id", o.fund_signatory_person_id).maybeSingle();
    if (d.active_version === v.version) await db().from("offering_documents").update({ countersigner_user_id: p?.user_id ?? null }).eq("id", d.id);
  }
  await event(d.offering_id, d.id, v.version, input.confirm ? "signing_setup_confirmed" : "signing_setup_changed", userId, { roles: input.config.signers.map((s) => s.role) });
  return { ok: true };
}

export async function investmentsForDocument(offeringId: string, documentId: string) {
  const { data: rows } = await db().from("investor_onboardings").select("id, application_id, investment_profile_id, offering_class_key, removed_at").eq("offering_id", offeringId).is("removed_at", null);
  const list = (rows ?? []) as any[];
  const profileIds = list.map((r) => r.investment_profile_id).filter(Boolean);
  const { data: profiles } = profileIds.length ? await db().from("investment_profiles").select("id, profile_type").in("id", profileIds) : { data: [] };
  const typeOf = new Map(((profiles ?? []) as any[]).map((p) => [p.id, p.profile_type]));
  const { data: sigs } = await db().from("document_signatures").select("id, application_id, investment_profile_id, signature_template_version, provider_completed_at, provider_sent_at, cancelled_at").eq("offering_document_id", documentId).is("cancelled_at", null);
  const sigIds = ((sigs ?? []) as any[]).map((s) => s.id);
  const { data: signers } = sigIds.length ? await db().from("document_signature_signers").select("signature_id, role_key, status, required").in("signature_id", sigIds) : { data: [] };
  return list.map((r) => {
    const sig = ((sigs ?? []) as any[]).find((s) => (r.application_id && s.application_id === r.application_id) || (r.investment_profile_id && s.investment_profile_id === r.investment_profile_id));
    const rows = sig ? ((signers ?? []) as any[]).filter((x) => x.signature_id === sig.id).map((x) => ({ role: x.role_key ?? "investor", status: x.status, required: x.required })) : [];
    const exec = toOfferingExecutionState(canonicalExecutionStatus({ signers: rows, providerCompleted: Boolean(sig?.provider_completed_at), providerSent: Boolean(sig?.provider_sent_at) }), rows.length > 0 || Boolean(sig?.provider_completed_at));
    return { onboardingId: r.id, executedVersion: sig?.signature_template_version ?? null, execution: exec as any, profileType: typeOf.get(r.investment_profile_id) ?? null, classKey: r.offering_class_key ?? null };
  });
}

export async function previewVersionImpact(userId: string, input: { documentId: string }) {
  const d = await docRow(input.documentId);
  await assertStaff(userId, d.offering_id);
  const inv = await investmentsForDocument(d.offering_id, d.id);
  return versionChangeImpact(inv, d.active_version);
}

/**
 * Puts an approved, correctly configured version into use.
 * - new_only: becomes the Fund template; anyone already sent or signed keeps their version.
 * - all: becomes the template and everyone already sent/signed gets an open re-sign item.
 * - single: used for one investor only; the Fund template is unchanged.
 * Nothing is sent automatically, and signed documents never change.
 */
export async function activateDocumentVersion(
  userId: string,
  input: { documentId: string; version: number; scope?: RolloutScope | undefined; targetOnboardingId?: string | null | undefined; note?: string | null | undefined; impactAcknowledged?: boolean | undefined },
) {
  const d = await docRow(input.documentId);
  await assertTemplateEditor(userId, d, input.version);
  const v = await versionRow(d.id, input.version);
  const templates = await approvedTemplateVersions(d.offering_id);
  if (v.self_serve_review_state && v.self_serve_review_state !== "approved") throw new Error("Approve this draft before making it available.");
  if (v.approval_status === "uploaded_review_required" && !templates.has(`${d.id}:${v.version}`)) {
    // Self-serve: putting a version in use is the approval; recorded with who did it.
    await assertNoLeftoverBlanks(d, v);
    await (await import("@/lib/legal-name-gate.server")).assertLegalName({ offeringId: d.offering_id }, "offering_document_approval");
    await db().from("offering_document_versions").update({ approval_status: "approved", approved_by: userId, approved_at: now() }).eq("id", v.id);
    await event(d.offering_id, d.id, v.version, "version_approved", userId, { selfServe: true });
    v.approval_status = "approved";
  }
  if (v.approval_status === "superseded" || requiresDocumentApproval(v.approval_status, templates.has(`${d.id}:${v.version}`))) throw new Error("Approve this version before activating it.");
  if (d.usage === "signature" && v.signing_config_status !== "confirmed") throw new Error("Confirm the signing setup for this version first.");
  const replacing = !!d.active_version && d.active_version !== v.version;
  const scope: RolloutScope = input.scope ?? (replacing ? (input.impactAcknowledged ? "new_only" : (null as any)) : "new_only");
  if (!scope) throw new Error("Choose who should get the new version.");
  const rollout = { rollout_scope: scope, rollout_note: input.note || null, rolled_out_by: userId, rolled_out_at: now() };

  if (scope === "single") {
    if (!input.targetOnboardingId) throw new Error("Choose the investor this version is for.");
    const { data: t } = await db().from("investor_onboardings").select("id, offering_id").eq("id", input.targetOnboardingId).maybeSingle();
    if (!t || t.offering_id !== d.offering_id) throw new Error("That investor isn't part of this Fund.");
    await db().from("offering_document_versions").update({ ...rollout, target_onboarding_id: t.id }).eq("id", v.id);
    await event(d.offering_id, d.id, v.version, "version_assigned_individual", userId, { onboardingId: t.id });
    await reconcile([t.id], userId);
    return { ok: true, resign: 0 };
  }

  const previous = d.active_version as number | null;
  let resignIds: string[] = [];
  if (replacing) {
    if (scope === "all") resignIds = resignTargets(await investmentsForDocument(d.offering_id, d.id), previous);
    // Earlier versions become history; executed Investments keep the version they signed.
    await db().from("offering_document_versions").update({ approval_status: "superseded", superseded_at: now() }).eq("offering_document_id", d.id).eq("version", previous);
    await event(d.offering_id, d.id, previous, "version_superseded", userId);
  }
  const signers = (v.signing_config?.signers ?? []) as any[];
  const countersign = signers.some((s) => s.role === "fund_signatory");
  // "dual" means investor signs, then the fund manager countersigns. A fund-signatory-only version (e.g. the Operating Agreement) is not dual.
  const investorSigns = signers.some((s) => s.role !== "fund_signatory");
  let countersigner: string | null = null;
  if (countersign) {
    const { data: o } = await db().from("offerings").select("fund_signatory_person_id").eq("id", d.offering_id).maybeSingle();
    const { data: p } = o?.fund_signatory_person_id ? await db().from("persons").select("user_id").eq("id", o.fund_signatory_person_id).maybeSingle() : { data: null };
    countersigner = p?.user_id ?? null;
  }
  await db()
    .from("offering_documents")
    .update({
      active_version: v.version,
      file_path: v.file_path,
      file_name: v.file_name,
      file_size_bytes: v.file_size_bytes,
      signature_template_version: v.version,
      signing_mode: countersign && investorSigns ? "dual" : countersign ? "investor_only" : d.signing_mode,
      countersigner_user_id: countersign ? countersigner : d.countersigner_user_id,
    })
    .eq("id", d.id);
  await db().from("offering_document_versions").update({ ...rollout, target_onboarding_id: null }).eq("id", v.id);
  if (resignIds.length) {
    await db().from("offering_document_resign_items").upsert(
      resignIds.map((id) => ({ offering_id: d.offering_id, offering_document_id: d.id, onboarding_id: id, from_version: previous, to_version: v.version, created_by: userId })),
      { onConflict: "offering_document_id,onboarding_id,to_version", ignoreDuplicates: true },
    );
  }
  await event(d.offering_id, d.id, v.version, "version_activated", userId, { scope, resign: resignIds.length });
  await reconcile(resignIds, userId);
  await refreshFundSummaries(d.offering_id);
  return { ok: true, resign: resignIds.length };
}

/** Re-saves the dashboard status of every live investor in the fund after its documents change (display cache only). */
export async function refreshFundSummaries(offeringId: string) {
  try {
    const { data: rows } = await db().from("investor_onboardings").select("*").eq("offering_id", offeringId).is("removed_at", null);
    const { readinessForMany, saveReadinessSummary } = await import("@/lib/investor-onboarding.server");
    const list = (rows ?? []) as any[];
    for (let i = 0; i < list.length; i += 50) {
      const chunk = list.slice(i, i + 50);
      const results = await readinessForMany(chunk);
      await Promise.all(results.map(({ result }, idx) => saveReadinessSummary(chunk[idx], result)));
    }
  } catch {
    // A stale dashboard summary never undoes the document change; the dashboard refreshes it later.
  }
}

async function reconcile(onboardingIds: string[], userId: string) {
  if (!onboardingIds.length) return;
  try {
    const { reconcileInvestmentReadiness } = await import("@/lib/investor-onboarding.server");
    for (const id of onboardingIds) await reconcileInvestmentReadiness(id, { actorUserId: userId, trigger: "document_version_rollout" } as any).catch(() => null);
  } catch {
    // Readiness refresh never undoes the rollout.
  }
}

/** Counts per choice for the Replace dialog, plus the investors to pick from for "Only one investor". */
export async function rolloutPreview(userId: string, input: { documentId: string }) {
  const d = await docRow(input.documentId);
  await assertTemplateEditor(userId, d);
  const inv = await investmentsForDocument(d.offering_id, d.id);
  const { data: rows } = await db().from("investor_onboardings").select("id, investment_profile_id").eq("offering_id", d.offering_id).is("removed_at", null);
  const pids = ((rows ?? []) as any[]).map((r) => r.investment_profile_id).filter(Boolean);
  const { data: profiles } = pids.length ? await db().from("investment_profiles").select("id, legal_name").in("id", pids) : { data: [] };
  const nameOf = new Map(((profiles ?? []) as any[]).map((p) => [p.id, p.legal_name || "Investor"]));
  return {
    counts: rolloutCounts(inv, d.active_version),
    hasActive: !!d.active_version,
    investors: ((rows ?? []) as any[]).map((r) => ({ onboardingId: r.id as string, name: (nameOf.get(r.investment_profile_id) as string) ?? "Investor (no profile yet)" })),
  };
}

export async function resolveResignItem(userId: string, input: { id: string; status: "sent" | "signed" | "waived" }) {
  const { data: item } = await db().from("offering_document_resign_items").select("*").eq("id", input.id).maybeSingle();
  if (!item) throw new Error("That re-sign item was not found.");
  await assertStaff(userId, item.offering_id);
  await db().from("offering_document_resign_items").update({ status: input.status, resolved_by: userId, resolved_at: now() }).eq("id", item.id);
  await event(item.offering_id, item.offering_document_id, item.to_version, `resign_${input.status}`, userId, { onboardingId: item.onboarding_id });
  await reconcile([item.onboarding_id], userId);
  return { ok: true };
}

// ------------------------------------------------------------------ manager change requests

export async function requestDocumentChange(
  userId: string,
  input: { documentId: string; filePath: string; fileName: string; fileSizeBytes: number; scope: RolloutScope; targetOnboardingId?: string | null | undefined; note?: string | null | undefined },
) {
  const d = await docRow(input.documentId);
  await assertRead(userId, d.offering_id);
  if (!input.filePath.startsWith(`${d.offering_id}/`)) throw new Error("That file does not belong to this fund.");
  if (input.scope === "single" && !input.targetOnboardingId && !input.note?.trim()) throw new Error("Name the investor this version is for.");
  const { error } = await db().from("offering_document_change_requests").insert({
    offering_id: d.offering_id, offering_document_id: d.id, file_path: input.filePath, file_name: input.fileName, file_size_bytes: input.fileSizeBytes,
    rollout_scope: input.scope, target_onboarding_id: input.targetOnboardingId || null, note: input.note || null, requested_by: userId,
  });
  if (error) throw new Error(error.message);
  await event(d.offering_id, d.id, null, "change_requested", userId, { scope: input.scope });
  return { ok: true };
}

/** Accepting turns the proposed file into a new version awaiting review; it is never activated here. */
export async function decideChangeRequest(userId: string, input: { id: string; decision: "accept" | "decline"; note?: string | null | undefined }) {
  const { data: r } = await db().from("offering_document_change_requests").select("*").eq("id", input.id).maybeSingle();
  if (!r) throw new Error("That request was not found.");
  await assertStaff(userId, r.offering_id);
  if (r.status !== "pending") throw new Error("That request was already decided.");
  if (input.decision === "decline" && !input.note?.trim()) throw new Error("Give a reason for declining.");
  let createdVersion: number | null = null;
  if (input.decision === "accept") {
    // Copy into the fund's setup path so the version passes the same file checks.
    createdVersion = (await uploadDocumentVersion(userId, { documentId: r.offering_document_id, filePath: r.file_path, fileName: r.file_name, fileSizeBytes: Number(r.file_size_bytes) })).version;
    await db().from("offering_document_versions").update({ rollout_scope: r.rollout_scope, target_onboarding_id: r.target_onboarding_id, rollout_note: r.note }).eq("offering_document_id", r.offering_document_id).eq("version", createdVersion);
  }
  await db().from("offering_document_change_requests").update({ status: input.decision === "accept" ? "accepted" : "declined", decided_by: userId, decided_at: now(), decision_note: input.note || null, created_version: createdVersion }).eq("id", r.id);
  await event(r.offering_id, r.offering_document_id, createdVersion, `change_request_${input.decision}ed`, userId);
  return { ok: true, version: createdVersion };
}

/** Documents that apply to the caller's own Investment, with a plain action label. */
export async function investorDocuments(userId: string, onboardingId: string) {
  const { data: row, error: rowError } = await db().from("investor_onboardings").select("id, offering_id, investor_user_id, investment_profile_id, application_id, offering_class_key, stage, executed_snapshot").eq("id", onboardingId).maybeSingle();
  if (rowError) throw new Error("Your investment could not be loaded. Please try again.");
  if (!row || row.investor_user_id !== userId) forbid("that investment isn't yours.");
  const { data: profile, error: profileError } = row.investment_profile_id ? await db().from("investment_profiles").select("profile_type").eq("id", row.investment_profile_id).maybeSingle() : { data: null, error: null };
  if (profileError) throw new Error("Your investing profile could not be loaded. Please try again.");
  const { data: docs, error: docsError } = await db().from("offering_documents").select("id, title, usage, applicability, active_version, requires_signature, document_category, doc_type").eq("offering_id", row.offering_id).is("removed_at", null);
  if (docsError) throw new Error("Your documents could not be loaded. Please try again.");
  // Funds that sign the Subscription Agreement with the questionnaire and final step never ask for a signing window on it.
  const { data: signingChoice } = await db().from("offerings").select("subscription_signing_method").eq("id", row.offering_id).maybeSingle();
  const qsub = await import("./questionnaire-subscription");
  const questionnaireSigning = qsub.subscriptionSignedByQuestionnaire(row.executed_snapshot, ((docs ?? []) as any[]).map((d) => ({ id: String(d.id), category: d.document_category ?? d.doc_type, requiresSignature: d.usage ? d.usage === "signature" : Boolean(d.requires_signature) })), signingChoice?.subscription_signing_method ?? null);
  const signedInQuestionnaire = (d: any) => questionnaireSigning && String(d.document_category ?? d.doc_type ?? "").toLowerCase().includes("subscription");
  const { outsideSubscriptionStates } = await import("./prior-signed-documents.server");
  const { outsideSignedOn, outsideSignedLabel } = await import("./outside-subscription-document");
  const outside = (await outsideSubscriptionStates(db(), [row.id])).get(row.id) ?? null;
  const applicable = ((docs ?? []) as any[]).filter((d) => documentApplies(d.applicability, { profileType: profile?.profile_type ?? null, classKey: row.offering_class_key ?? null }));
  const { data: acks, error: acksError } = await db().from("investment_document_acknowledgments").select("offering_document_id, version").eq("onboarding_id", row.id);
  if (acksError) throw new Error("Document acknowledgments could not be loaded. Please try again.");
  const inv = await Promise.all(applicable.map(async (d) => (await investmentsForDocument(row.offering_id, d.id)).find((i) => i.onboardingId === row.id)));
  const ids = applicable.map((d) => d.id);
  const { documentPublicationFor } = await import("./investor-document-publication.server");
  const { data: retainedSignatures, error: signatureError } = row.application_id
    ? await db().from("document_signatures").select("offering_document_id, signature_template_version, provider_completed_at, cancelled_at, superseded_by").eq("application_id", row.application_id)
    : { data: [], error: null };
  if (signatureError) throw new Error("Document approval status could not be loaded. Please try again.");
  const publication = await documentPublicationFor(db(), applicable, row.id, retainedSignatures ?? [], row.offering_id);
  const [{ data: singles, error: singlesError }, { data: resign, error: resignError }] = await Promise.all([
    ids.length ? db().from("offering_document_versions").select("offering_document_id, version, target_onboarding_id").in("offering_document_id", ids).eq("rollout_scope", "single").eq("target_onboarding_id", row.id) : { data: [] },
    ids.length ? db().from("offering_document_resign_items").select("offering_document_id, from_version, to_version").eq("onboarding_id", row.id).eq("status", "open") : { data: [] },
  ]);
  if (singlesError || resignError) throw new Error("Your document versions could not be loaded. Please try again.");
  // Same rule as readiness: "New investors only" never reopens what this investor already completed.
  const completedSigs = ((retainedSignatures ?? []) as any[]).filter((x) => x.provider_completed_at && !x.cancelled_at && !x.superseded_by);
  const keptIds = new Set(retainedDocumentCompletion({
    needsAck: [],
    needsSignature: applicable.map((d) => ({ id: String(d.id), usage: d.usage ?? null, legacyRequiresSignature: Boolean(d.requires_signature), activeVersion: d.active_version ?? null })),
    acks: ((acks ?? []) as any[]).map((a) => ({ documentId: String(a.offering_document_id), version: Number(a.version) })),
    signedDocumentIds: new Set(),
    hasSigned: completedSigs.length > 0,
    openResignDocumentIds: new Set(((resign ?? []) as any[]).map((x) => String(x.offering_document_id))),
  }).retainedIds);
  return applicable.map((d, i) => {
    const kept = keptIds.has(String(d.id)) && (inv[i]?.execution ?? "not_sent") === "not_sent"
      && !((acks ?? []) as any[]).some((a) => a.offering_document_id === d.id && a.version === d.active_version);
    if (kept) {
      const ackedVersion = Math.max(...((acks ?? []) as any[]).filter((a) => a.offering_document_id === d.id).map((a) => Number(a.version)), 0);
      return { id: d.id, title: d.title, approvalLabel: publication.get(d.id)?.label ?? "Awaiting document approval", canRead: true, action: "Completed", versionLabel: ackedVersion ? `Your version v${ackedVersion}` : null, signedOutside: false };
    }
    const applied = appliedVersionFor(row.id, d.active_version, ((singles ?? []) as any[]).filter((x) => x.offering_document_id === d.id).map((x) => ({ targetOnboardingId: x.target_onboarding_id, version: x.version })));
    const rs = ((resign ?? []) as any[]).find((x) => x.offering_document_id === d.id);
    const versionLabel = rs ? `Re-sign needed: v${rs.from_version ?? "?"} → v${rs.to_version}` : applied.reason === "individual" ? `Individual version v${applied.version}` : applied.version != null ? `Fund template v${applied.version}` : null;
    const acknowledged = ((acks ?? []) as any[]).some((a) => a.offering_document_id === d.id && a.version === d.active_version);
    const signedOutside = (inv[i]?.execution ?? "not_sent") === "not_sent" ? outsideSignedOn(d, outside) : null;
    if (signedOutside != null) {
      return { id: d.id, title: d.title, approvalLabel: publication.get(d.id)?.label ?? "Awaiting document approval", canRead: publication.get(d.id)?.ready === true, action: "Completed", versionLabel: outsideSignedLabel(signedOutside), signedOutside: true };
    }
    return {
      id: d.id,
      title: d.title,
      approvalLabel: publication.get(d.id)?.label ?? "Awaiting document approval",
      canRead: publication.get(d.id)?.ready === true || (inv[i]?.execution ?? "not_sent") !== "not_sent",
      action: !publication.get(d.id)?.ready && (inv[i]?.execution ?? "not_sent") === "not_sent"
        ? "Not yet available"
        : closedInvestmentDocumentAction(
            investorDocumentAction(signedInQuestionnaire(d) && (inv[i]?.execution ?? "not_sent") === "not_sent" ? { usage: "reference", legacyRequiresSignature: false, acknowledged, execution: "not_sent" } : { usage: d.usage, legacyRequiresSignature: d.requires_signature, acknowledged, execution: inv[i]?.execution ?? "not_sent" }),
            { closed: row.stage === "closed", resignOpen: Boolean(rs), execution: inv[i]?.execution ?? "not_sent" },
          ),
      versionLabel: signedInQuestionnaire(d) && (inv[i]?.execution ?? "not_sent") === "not_sent" ? "Signed with your questionnaire and at the final step" : versionLabel,
      signedOutside: false,
    };
  });
}

export async function acknowledgeDocument(userId: string, input: { onboardingId: string; documentId: string }) {
  const { data: row } = await db().from("investor_onboardings").select("id, offering_id, investor_user_id, investment_profile_id, offering_class_key").eq("id", input.onboardingId).maybeSingle();
  if (!row || row.investor_user_id !== userId) forbid("that investment isn't yours.");
  const d = await docRow(input.documentId);
  if (d.offering_id !== row.offering_id) forbid("that document isn't part of this investment.");
  if (d.usage !== "acknowledgment" || !d.active_version) throw new Error("This document doesn't need an acknowledgment.");
  const { data: profile } = row.investment_profile_id ? await db().from("investment_profiles").select("profile_type").eq("id", row.investment_profile_id).maybeSingle() : { data: null };
  if (!documentApplies(d.applicability, { profileType: profile?.profile_type ?? null, classKey: row.offering_class_key ?? null })) forbid("that document doesn't apply to this investment.");
  await db().from("investment_document_acknowledgments").upsert(
    { onboarding_id: row.id, offering_document_id: d.id, version: d.active_version, acknowledged_by: userId },
    { onConflict: "onboarding_id,offering_document_id,version", ignoreDuplicates: true },
  );
  await event(d.offering_id, d.id, d.active_version, "acknowledged", userId, { onboardingId: row.id });
  try {
    const { reconcileInvestmentReadiness } = await import("@/lib/investor-onboarding.server");
    await reconcileInvestmentReadiness(row.id, { actorUserId: userId, trigger: "document_acknowledged" });
  } catch {
    // A failed readiness refresh never undoes the acknowledgment.
  }
  return { ok: true };
}

/**
 * Server-only: files the client uploaded with their new fund request become versions in Setup's
 * Documents, each needing the usual review and explicit activation. Only called after the caller
 * was authorized for the request (submission by the client's member, or Operations conversion).
 * Paths must sit under that client's request folder; files already imported are skipped.
 */
export async function importRequestDocuments(userId: string, input: { offeringId: string; clientId: string; documents: { kind: string; fileName: string; path: string }[] }) {
  const prefix = `client/${input.clientId}/fund-requests/`;
  const imported: string[] = [];
  const failed: string[] = [];
  const formation: string[] = [];
  const { data: prior } = await db().from("offering_document_events").select("detail").eq("offering_id", input.offeringId).eq("event", "request_document_imported");
  const done = new Set(((prior ?? []) as any[]).map((e) => e.detail?.sourcePath).filter(Boolean));
  for (const doc of input.documents) {
    const name = String(doc.fileName ?? "").trim() || "document.pdf";
    if (!doc.path?.startsWith(prefix) || doc.path.includes("..")) { failed.push(name); continue; }
    if (done.has(doc.path)) continue;
    const { requestDocumentCategory, sameFileName } = await import("@/lib/offering-document-model");
    const target = requestDocumentCategory(String(doc.kind ?? ""));
    if (!target) { formation.push(name); continue; }
    const { data: existingFiles } = await db().from("offering_document_versions").select("file_name").eq("offering_id", input.offeringId);
    if (((existingFiles ?? []) as any[]).some((f) => sameFileName(String(f.file_name ?? ""), name))) continue;
    try {
      const { data: blob, error: readError } = await db().storage.from("client-contracts").download(doc.path);
      if (readError || !blob) throw new Error("Could not read the uploaded file.");
      const { category, title } = target;
      const { id } = await createSetupDocumentRow(userId, { offeringId: input.offeringId, category, title });
      const dest = `${input.offeringId}/${Date.now()}-${name.replace(/[^a-zA-Z0-9._-]+/g, "_")}`;
      const { error } = await db().storage.from("offering-files").upload(dest, blob);
      if (error) throw new Error(error.message);
      await appendDocumentVersion(userId, await docRow(id), { filePath: dest, fileName: name, fileSizeBytes: blob.size });
      await event(input.offeringId, id, null, "request_document_imported", userId, { sourcePath: doc.path, fileName: name, kind: doc.kind });
      imported.push(name);
    } catch (e) {
      console.warn("[offering-documents] request document not imported", (e as Error).message);
      failed.push(name);
    }
  }
  return { imported, failed, formation };
}
