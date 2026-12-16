/** Owner-scoped archive: no manager or staff role may substitute for ownership. */
type SignedDocument = { id: string; title: string; version: number | null; snapshotVersion: number | null; signedAt: string | null; hasCopy: boolean; replaced: boolean; fullyExecuted: boolean; executedAt: string | null };
export async function investorSignedDocuments(db: any, userId: string, onboardingId: string): Promise<SignedDocument[]> {
  const { data: row, error } = await db.from("investor_onboardings")
    .select("id, investor_user_id, application_id, executed_snapshot, removed_at").eq("id", onboardingId).maybeSingle();
  if (error) throw new Error("Your submitted documents could not be loaded. Please try again.");
  if (!row || row.investor_user_id !== userId || row.removed_at) throw new Error("This investment is not available to this account.");
  if (!row.executed_snapshot || !row.application_id) return [];
  return submittedSignedDocuments(db, row.application_id);
}

/** Shared evidence read; callers must authorize the exact investment first. */
export async function submittedSignedDocuments(db: any, applicationId: string): Promise<SignedDocument[]> {
  const { data: signatures, error: signaturesError } = await db.from("document_signatures")
    .select("id, offering_document_id, signature_template_version, snapshot_version, signed_at, provider_completed_at, provider_status, provider, pdf_path, executed_pdf_path, executed_at, cancelled_at, superseded_by")
    .eq("application_id", applicationId).order("signed_at", { ascending: false });
  if (signaturesError) throw new Error("Your signed documents could not be loaded. Please try again.");
  const completed = (signatures ?? []).filter((s: any) => !s.cancelled_at &&
    (s.provider_status === "completed" || ((!s.provider || s.provider === "internal" || s.provider === "native") && s.signed_at)));
  const ids = [...new Set(completed.map((s: any) => s.offering_document_id).filter(Boolean))];
  const { data: documents, error: documentError } = ids.length
    ? await db.from("offering_documents").select("id, title").in("id", ids)
    : { data: [], error: null };
  if (documentError) throw new Error("Document names could not be loaded. Please try again.");
  return completed.map((s: any) => ({
    id: s.id as string,
    title: (documents ?? []).find((d: any) => d.id === s.offering_document_id)?.title ?? "Signed document",
    version: s.signature_template_version as number | null,
    snapshotVersion: s.snapshot_version as number | null,
    signedAt: (s.provider_completed_at ?? s.signed_at) as string | null,
    hasCopy: Boolean(s.pdf_path),
    replaced: Boolean(s.superseded_by),
    fullyExecuted: Boolean(s.executed_pdf_path),
    executedAt: (s.executed_at ?? null) as string | null,
  }));
}

export async function investorSignedCopy(db: any, userId: string, input: { onboardingId: string; signatureId: string }) {
  const documents = await investorSignedDocuments(db, userId, input.onboardingId);
  if (!documents.some((d: any) => d.id === input.signatureId && d.hasCopy)) throw new Error("That signed copy is not available for this investment.");
  const { data: signature, error } = await db.from("document_signatures").select("pdf_path, executed_pdf_path").eq("id", input.signatureId).maybeSingle();
  if (error || !signature?.pdf_path) throw new Error("Your signed copy could not be loaded.");
  const result = await db.storage.from("signed-documents").createSignedUrl(signature.executed_pdf_path ?? signature.pdf_path, 300, { download: true });
  if (result.error || !result.data?.signedUrl) throw new Error("Your signed copy could not be opened. Please try again.");
  return { url: result.data.signedUrl as string };
}

/**
 * Signed copies Harmonious or the fund loaded for this investment (paperwork completed outside the
 * platform). Owner-scoped like the archive above; replaced and withdrawn copies and internal notes stay hidden.
 */
type LoadedCopy = { id: string; title: string; signedOn: string | null };
async function ownedInvestment(db: any, userId: string, onboardingId: string) {
  const { data: row, error } = await db.from("investor_onboardings").select("id, investor_user_id, offering_id, removed_at").eq("id", onboardingId).maybeSingle();
  if (error) throw new Error("Your signed documents could not be loaded. Please try again.");
  if (!row || row.investor_user_id !== userId || row.removed_at) throw new Error("This investment is not available to this account.");
  return row;
}
async function activeLoadedCopies(db: any, onboardingId: string): Promise<any[]> {
  const { data, error } = await db.from("prior_signed_documents").select("id, document_kind, title, signed_on, signed_on_confirmed, note, replaces_id, storage_path, created_at")
    .eq("onboarding_id", onboardingId).order("signed_on", { ascending: false });
  if (error) throw new Error("Your signed documents could not be loaded. Please try again.");
  const rows = (data ?? []) as any[];
  const { withdrawnPriorDocIds } = await import("@/lib/prior-signed-documents.server");
  const { retiredWixTaxCopy } = await import("@/lib/prior-doc-withdrawal");
  const withdrawn = await withdrawnPriorDocIds(db, [onboardingId]);
  const replaced = new Set(rows.map((d) => d.replaces_id).filter(Boolean));
  return rows.filter((d) => !replaced.has(d.id) && !withdrawn.has(d.id) && !retiredWixTaxCopy({ kind: d.document_kind, note: d.note, withdrawn: false }));
}
export async function investorLoadedCopies(db: any, userId: string, onboardingId: string): Promise<LoadedCopy[]> {
  await ownedInvestment(db, userId, onboardingId);
  const { priorDocumentTitle } = await import("@/lib/prior-document-labels");
  return (await activeLoadedCopies(db, onboardingId)).map((d) => ({
    id: d.id as string, title: priorDocumentTitle(d.title as string),
    signedOn: d.signed_on_confirmed === false ? null : (d.signed_on as string | null),
  }));
}
export async function investorLoadedCopy(db: any, userId: string, input: { onboardingId: string; documentId: string }) {
  const row = await ownedInvestment(db, userId, input.onboardingId);
  const doc = (await activeLoadedCopies(db, input.onboardingId)).find((d) => d.id === input.documentId);
  if (!doc?.storage_path) throw new Error("That signed copy is not available for this investment.");
  await db.from("investor_onboarding_events").insert({ onboarding_id: input.onboardingId, offering_id: row.offering_id, event: "prior_signed_document_opened", actor_user_id: userId, actor_role: "investor", detail: { document_id: doc.id } }).then(() => null, () => null);
  const result = await db.storage.from("signed-documents").createSignedUrl(doc.storage_path, 300, { download: true });
  if (result.error || !result.data?.signedUrl) throw new Error("Your signed copy could not be opened. Please try again.");
  return { url: result.data.signedUrl as string };
}
