/**
 * Documents an investor completed in another system before joining Harmonious.
 * Harmonious staff or that fund's managers upload the finished copy; records are permanent
 * (DB trigger), corrections upload a replacement, and Undo appends a reasoned withdrawal
 * (prior_signed_document_withdrawals) that keeps the copy on file. Evidence only: never marks a step signed,
 * funded or verified.
 */
import { retiredWixTaxCopy, withdrawalRefusal, withdrawnPriorDocs } from "@/lib/prior-doc-withdrawal";
import { priorDocumentTitle, priorDocumentNote } from "@/lib/prior-document-labels";
import { assignmentDocumentDate } from "@/lib/fund-file-assignment";

const STAFF = ["admin", "super_admin", "operations", "fund_administration"];
const BUCKET = "signed-documents";

export const PRIOR_DOC_KINDS = {
  subscription_agreement: "Subscription Agreement",
  operating_agreement: "Operating / Partnership Agreement",
  ppm_acknowledgment: "PPM acknowledgment",
  tax_form: "Signed W-9 or W-8",
  side_letter: "Side letter",
  accreditation: "Accreditation evidence",
  schedule_k1: "Schedule K-1",
  capital_account_statement: "Capital account statement",
  capital_call_notice: "Capital call notice",
  distribution_notice: "Distribution notice",
  funding_confirmation: "Wire or funding confirmation",
  investment_other: "Other investment document",
  other: "Other signed document",
} as const;
export type PriorDocKind = keyof typeof PRIOR_DOC_KINDS;

export async function access(db: any, userId: string, fundId: string, onboardingId: string) {
  const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
  const [roles, manager, ob] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    fundMembershipAllows(await fundAccessDb(), userId, fundId, "manager").catch(() => null),
    db.from("investor_onboardings").select("id, offering_id, removed_at").eq("id", onboardingId).maybeSingle(),
  ]);
  if (roles.error || manager === null || ob.error) throw new Error("Access could not be checked.");
  const staff = (roles.data ?? []).some((r: any) => STAFF.includes(r.role));
  if (!staff && !manager) throw new Error("Only Harmonious or this fund's managers can do this.");
  if (!ob.data || ob.data.offering_id !== fundId || ob.data.removed_at) throw new Error("That investor isn't in this fund.");
  return staff ? "harmonious" : "fund_manager";
}

/** Documents currently undone for these investments (latest withdrawal entry wins). Unreadable → none. */
export async function withdrawnPriorDocIds(db: any, onboardingIds: string[]): Promise<Map<string, { reason: string | null; at: string }>> {
  const ids = [...new Set(onboardingIds)];
  const rows: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await db.from("prior_signed_document_withdrawals").select("document_id, action, reason, created_at").in("onboarding_id", ids.slice(i, i + 100));
    if (r.error) { console.error("prior document withdrawals read failed (treated as none)"); continue; }
    rows.push(...(r.data ?? []));
  }
  return withdrawnPriorDocs(rows);
}

export async function listPriorDocs(db: any, userId: string, input: { fundId: string; onboardingId: string }) {
  await access(db, userId, input.fundId, input.onboardingId);
  const { data, error } = await db.from("prior_signed_documents").select("id, document_kind, title, signed_on, signed_on_confirmed, file_name, note, uploaded_by_role, replaces_id, created_at")
    .eq("onboarding_id", input.onboardingId).order("created_at", { ascending: false });
  if (error) throw new Error("Previously signed documents could not be loaded.");
  const replaced = new Set(((data ?? []) as any[]).map((d) => d.replaces_id).filter(Boolean));
  const withdrawn = await withdrawnPriorDocIds(db, [input.onboardingId]);
  const sig = await (await import("@/lib/prior-doc-signatures.server")).priorDocSignatureStates([input.onboardingId]);
  const visible = ((data ?? []) as any[]).filter((d) => !retiredWixTaxCopy({ kind: d.document_kind, note: d.note, withdrawn: withdrawn.has(d.id) }));
  return visible.map((d) => ({
    signature: sig.get(d.id) ?? null,
    id: d.id as string, kind: d.document_kind as PriorDocKind, kindLabel: PRIOR_DOC_KINDS[d.document_kind as PriorDocKind] ?? "Document",
    title: priorDocumentTitle(d.title as string), signedOn: d.signed_on as string, dateNeeded: d.signed_on_confirmed === false, fileName: d.file_name as string, note: priorDocumentNote(d.note as string | null),
    uploadedBy: d.uploaded_by_role === "harmonious" ? "Harmonious" : "Fund manager", uploadedAt: d.created_at as string, replaced: replaced.has(d.id),
    withdrawn: withdrawn.has(d.id), withdrawnReason: withdrawn.get(d.id)?.reason ?? null, withdrawnAt: withdrawn.get(d.id)?.at ?? null,
  }));
}

export async function startPriorUpload(db: any, userId: string, input: { fundId: string; onboardingId: string; fileName: string }) {
  await access(db, userId, input.fundId, input.onboardingId);
  const safe = input.fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120) || "document.pdf";
  const path = `prior-imports/${input.fundId}/${input.onboardingId}/${crypto.randomUUID()}-${safe}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error("The upload could not be started.");
  return { path, token: data.token as string, signedUrl: data.signedUrl as string };
}

export async function recordPriorDoc(db: any, userId: string, input: { fundId: string; onboardingId: string; path: string; fileName: string; kind: PriorDocKind; title: string; signedOn: string; dateUnconfirmed?: boolean | undefined; note?: string | null | undefined; replacesId?: string | null | undefined; sourceFundFileId?: string | null | undefined }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  const prefix = `prior-imports/${input.fundId}/${input.onboardingId}/`;
  if (!input.path.startsWith(prefix) || input.path.includes("..")) throw new Error("That file isn't for this investor.");
  if (new Date(input.signedOn) > new Date()) throw new Error("The signed date can't be in the future.");
  const name = input.path.slice(prefix.length);
  const listed = await db.storage.from(BUCKET).list(prefix.slice(0, -1), { search: name });
  if (listed.error || !(listed.data ?? []).some((o: any) => o.name === name)) throw new Error("The file didn't finish uploading. Try again.");
  if (input.replacesId) {
    const { data: prev } = await db.from("prior_signed_documents").select("id, onboarding_id").eq("id", input.replacesId).maybeSingle();
    if (!prev || prev.onboarding_id !== input.onboardingId) throw new Error("The document being replaced wasn't found.");
    if (!(input.note ?? "").trim()) throw new Error("Give a reason for the replacement.");
    if ((await withdrawnPriorDocIds(db, [input.onboardingId])).has(input.replacesId)) throw new Error("That document was undone. Load a new document instead.");
  }
  if (input.sourceFundFileId) {
    const { data: source, error: sourceError } = await db.from("fund_files").select("id, offering_id, status, deleted_at").eq("id", input.sourceFundFileId).maybeSingle();
    if (sourceError || !source || source.offering_id !== input.fundId || source.status !== "signed" || source.deleted_at) throw new Error("The original fund document is not available for assignment.");
  }
  const { data, error } = await db.from("prior_signed_documents").insert({
    offering_id: input.fundId, onboarding_id: input.onboardingId, document_kind: input.kind, title: input.title.trim(),
    signed_on: input.signedOn, signed_on_confirmed: !input.dateUnconfirmed, storage_path: input.path, file_name: input.fileName, note: input.note?.trim() || null,
    uploaded_by: userId, uploaded_by_role: role, replaces_id: input.replacesId ?? null, source_fund_file_id: input.sourceFundFileId ?? null,
  }).select("id").single();
  if (error) throw new Error(error.code === "23505" ? "That fund document has already been assigned." : "The document could not be saved.");
  // Loaded per investor = completed outside the platform: read the signatures now.
  const { analyzePriorDoc } = await import("@/lib/prior-doc-signatures.server");
  await analyzePriorDoc(data.id, userId).catch((e) => console.error("signature check skipped", (e as Error).message));
  if (input.kind === "subscription_agreement") {
    // One-step upload: a fund manager's signed copy with its signed date also records the outside-signing mark.
    const { data: ob } = await db.from("investor_onboardings").select("executed_snapshot").eq("id", input.onboardingId).maybeSingle();
    if (shouldAutoMarkOutside({ kind: input.kind, role, signedOnPlatform: !!ob?.executed_snapshot })) {
      await db.from("outside_subscription_marks").insert({
        offering_id: input.fundId, onboarding_id: input.onboardingId, action: "marked", signed_on: input.signedOn,
        note: "Recorded with the signed copy upload", actor_user_id: userId, actor_role: role,
      }).then(() => null, (e: unknown) => console.error("auto outside mark skipped", e));
    }
    await reconcileOutside(input.onboardingId, userId);
  }
  await db.from("investor_onboarding_events").insert({ onboarding_id: input.onboardingId, offering_id: input.fundId, event: "prior_signed_document_loaded", actor_user_id: userId, actor_role: role, detail: { document_id: data.id, kind: input.kind, replaces: input.replacesId ?? null, source_fund_file_id: input.sourceFundFileId ?? null } }).then(() => null, () => null);
  return { id: data.id as string };
}

export async function canAssignFundFiles(db: any, userId: string) {
  const { data, error } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (error) throw new Error("Access could not be checked.");
  return ((data ?? []) as any[]).some((row) => STAFF.includes(row.role));
}

/** Staff read a stored signed file before assignment. This creates no records or notifications. */
export async function readFundFileForAssignment(db: any, userId: string, input: { fundId: string; fileId: string }) {
  if (!(await canAssignFundFiles(db, userId))) throw new Error("Only Harmonious staff can read fund documents for assignment.");
  const [{ data: file, error: fileError }, { data: existing, error: existingError }] = await Promise.all([
    db.from("fund_files").select("id, offering_id, file_name, storage_path, content_type, status, deleted_at").eq("id", input.fileId).eq("offering_id", input.fundId).is("deleted_at", null).maybeSingle(),
    db.from("prior_signed_documents").select("id").eq("source_fund_file_id", input.fileId).maybeSingle(),
  ]);
  if (fileError || existingError) throw new Error("The document could not be checked.");
  if (!file?.storage_path || file.status !== "signed") throw new Error("Only a signed, stored fund document can be read for assignment.");
  if (existing) throw new Error("That fund document has already been assigned.");
  const source = await db.storage.from("manager-uploads").download(file.storage_path);
  if (source.error || !source.data) throw new Error("The original document could not be read. Try again.");
  const bytes = new Uint8Array(await source.data.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new Error("The document is empty or too large to read automatically. Enter the signing date shown on it.");
  const fileName = String(file.file_name ?? "signed-document.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "signed-document.pdf";
  const recordedType = String(file.content_type || source.data.type || "").toLowerCase().split(";", 1)[0] ?? "";
  const extensionType = /\.pdf$/i.test(fileName) ? "application/pdf" : /\.png$/i.test(fileName) ? "image/png" : /\.(jpe?g)$/i.test(fileName) ? "image/jpeg" : /\.webp$/i.test(fileName) ? "image/webp" : "";
  const contentType = ["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(recordedType) ? recordedType : extensionType;
  if (!contentType) throw new Error("This file type cannot be read automatically. Enter the signing date shown on the document.");
  const base64 = Buffer.from(bytes).toString("base64");
  const part = contentType === "application/pdf"
    ? { type: "input_file", filename: fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`, file_data: `data:application/pdf;base64,${base64}` }
    : { type: "input_image", image_url: `data:${contentType};base64,${base64}` };
  const { readDocumentContentWithAi } = await import("@/lib/investor-document-ai.server");
  const out = await readDocumentContentWithAi(
    [part, { type: "input_text", text: `File name: ${fileName}` }],
    " The staff reviewer is assigning this already-signed fund document to an investor. For document_date, return the actual date printed by the investor's signature, never an upload date or a date inferred from the file name. If there are several dates, use the investor's signing date; use null when it is absent or unclear. Include printed investing-party and signer names in names.",
  );
  const names = (Array.isArray(out?.names) ? out.names : []).slice(0, 10).map((entry: any) => ({
    name: String(entry?.name ?? "").replace(/\d{5,}/g, "").slice(0, 200),
    role: ["person", "entity", "signer"].includes(entry?.role) ? entry.role : "person",
  })).filter((entry: { name: string }) => entry.name.trim());
  return {
    documentDate: assignmentDocumentDate(out?.document_date, new Date().toISOString().slice(0, 10)),
    names,
    signed: typeof out?.signed === "boolean" ? out.signed : null,
  };
}

/** Staff copy an existing signed fund file into the canonical investor signed-copy engine. */
export async function assignFundFileToInvestor(db: any, userId: string, input: { fundId: string; fileId: string; onboardingId: string; kind: PriorDocKind; title: string; signedOn: string; dateUnconfirmed?: boolean | undefined }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  if (role !== "harmonious") throw new Error("Only Harmonious staff can assign fund documents to investors.");
  const [{ data: file, error: fileError }, { data: existing, error: existingError }] = await Promise.all([
    db.from("fund_files").select("id, offering_id, title, file_name, storage_path, content_type, status, deleted_at").eq("id", input.fileId).eq("offering_id", input.fundId).is("deleted_at", null).maybeSingle(),
    db.from("prior_signed_documents").select("id").eq("source_fund_file_id", input.fileId).maybeSingle(),
  ]);
  if (fileError || existingError) throw new Error("The document assignment could not be checked.");
  if (!file?.storage_path || file.status !== "signed") throw new Error("Only a signed, stored fund document can be assigned.");
  if (existing) throw new Error("That fund document has already been assigned.");

  const source = await db.storage.from("manager-uploads").download(file.storage_path);
  if (source.error || !source.data) throw new Error("The original document could not be read. Try again.");
  const bytes = new Uint8Array(await source.data.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new Error("The original document is empty or too large to assign.");
  const fileName = String(file.file_name ?? `${input.title}.pdf`).slice(0, 255);
  const start = await startPriorUpload(db, userId, { fundId: input.fundId, onboardingId: input.onboardingId, fileName });
  const copied = await db.storage.from(BUCKET).uploadToSignedUrl(start.path, start.token, bytes, { contentType: file.content_type || source.data.type || "application/octet-stream" });
  if (copied.error) throw new Error("The investor's signed copy could not be saved.");
  try {
    return await recordPriorDoc(db, userId, {
      fundId: input.fundId, onboardingId: input.onboardingId, path: start.path, fileName,
      kind: input.kind, title: input.title, signedOn: input.signedOn, dateUnconfirmed: input.dateUnconfirmed,
      note: "Assigned from Fund Documents by Harmonious", sourceFundFileId: input.fileId,
    });
  } catch (error) {
    await db.storage.from(BUCKET).remove([start.path]).catch(() => null);
    throw error;
  }
}

export async function openPriorDoc(db: any, userId: string, input: { fundId: string; onboardingId: string; documentId: string }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  const { data } = await db.from("prior_signed_documents").select("id, onboarding_id, storage_path").eq("id", input.documentId).maybeSingle();
  if (!data || data.onboarding_id !== input.onboardingId) throw new Error("That document wasn't found.");
  await db.from("investor_onboarding_events").insert({ onboarding_id: input.onboardingId, offering_id: input.fundId, event: "prior_signed_document_opened", actor_user_id: userId, actor_role: role, detail: { document_id: data.id } }).then(() => null, () => null);
  const r = await db.storage.from(BUCKET).createSignedUrl(data.storage_path, 300, { download: true });
  if (r.error || !r.data?.signedUrl) throw new Error("The document could not be opened.");
  return { url: r.data.signedUrl as string };
}

/** Undo (withdraw) or restore a loaded document. Reason required; the file and record stay on file. */
export async function setPriorDocWithdrawn(db: any, userId: string, input: { fundId: string; onboardingId: string; documentId: string; withdrawn: boolean; reason: string }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  const { data: doc } = await db.from("prior_signed_documents").select("id, onboarding_id, document_kind").eq("id", input.documentId).maybeSingle();
  if (!doc || doc.onboarding_id !== input.onboardingId) throw new Error("That document wasn't found.");
  const [{ data: rep, error: repErr }, current] = await Promise.all([
    db.from("prior_signed_documents").select("id").eq("replaces_id", input.documentId).limit(1),
    withdrawnPriorDocIds(db, [input.onboardingId]),
  ]);
  if (repErr) throw new Error("This could not be checked. Try again.");
  const action = input.withdrawn ? "withdrawn" : "restored";
  const refusal = withdrawalRefusal({ action, reason: input.reason, replaced: (rep ?? []).length > 0, withdrawn: current.has(input.documentId) });
  if (refusal) throw new Error(refusal);
  if (!input.withdrawn && doc.document_kind === "subscription_agreement") {
    const { data: others } = await db.from("prior_signed_documents").select("id, replaces_id").eq("onboarding_id", input.onboardingId).eq("document_kind", "subscription_agreement");
    const replacedIds = new Set(((others ?? []) as any[]).map((o) => o.replaces_id).filter(Boolean));
    if (((others ?? []) as any[]).some((o) => o.id !== input.documentId && !replacedIds.has(o.id) && !current.has(o.id))) throw new Error("Another Subscription Agreement is already in use. Replace that one instead.");
  }
  const { error } = await db.from("prior_signed_document_withdrawals").insert({
    document_id: input.documentId, onboarding_id: input.onboardingId, offering_id: input.fundId, action, reason: input.reason.trim(), actor_user_id: userId, actor_role: role,
  });
  if (error) throw new Error("This could not be saved.");
  await db.from("investor_onboarding_events").insert({ onboarding_id: input.onboardingId, offering_id: input.fundId, event: input.withdrawn ? "prior_signed_document_withdrawn" : "prior_signed_document_restored", actor_user_id: userId, actor_role: role, detail: { document_id: input.documentId, kind: doc.document_kind } }).then(() => null, () => null);
  if (doc.document_kind === "subscription_agreement") await reconcileOutside(input.onboardingId, userId);
  return { ok: true };
}

/**
 * Subscription Agreement completed outside the platform. Staff or the fund's managers mark it;
 * it counts as signed once Harmonious or the fund manager has loaded the signed copy. Never touches funding.
 */
export async function outsideSubscriptionStates(db: any, onboardingIds: string[]) {
  const out = new Map<string, { marked: boolean; signedOn: string | null; copyLoaded: boolean; copyLoadedBy: "Harmonious" | "Fund manager" | null; copySignedOn: string | null; complete: boolean }>();
  if (!onboardingIds.length) return out;
  const ids = [...new Set(onboardingIds)];
  const marks: any[] = []; const docs: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const c = ids.slice(i, i + 100);
    const [m, d] = await Promise.all([
      db.from("outside_subscription_marks").select("onboarding_id, action, signed_on, created_at").in("onboarding_id", c).order("created_at", { ascending: false }),
      db.from("prior_signed_documents").select("id, onboarding_id, replaces_id, uploaded_by_role, document_kind, signed_on, created_at").in("onboarding_id", c).eq("document_kind", "subscription_agreement").order("created_at", { ascending: false }),
    ]);
    if (m.error || d.error) { console.error("outside subscription read failed (treated as none)"); continue; }
    marks.push(...(m.data ?? [])); docs.push(...(d.data ?? []));
  }
  const replaced = new Set(docs.map((d) => d.replaces_id).filter(Boolean));
  const withdrawn = await withdrawnPriorDocIds(db, ids);
  const sig = await (await import("@/lib/prior-doc-signatures.server")).priorDocSignatureStates(ids);
  for (const id of ids) {
    const latest = marks.find((m) => m.onboarding_id === id);
    const marked = latest?.action === "marked";
    const copy = docs.find((d) => d.onboarding_id === id && !replaced.has(d.id) && !withdrawn.has(d.id));
    const copyLoaded = Boolean(copy);
    // A signed copy loaded by Harmonious is itself the record that the investor signed.
    const harmoniousCopy = copy?.uploaded_by_role === "harmonious";
    out.set(id, { marked, signedOn: marked ? latest.signed_on : (harmoniousCopy ? ((((copy?.signed_on as string | null) ?? String(copy?.created_at ?? "").slice(0, 10)) || null)) : null), copyLoaded, copyLoadedBy: copy ? (copy.uploaded_by_role === "harmonious" ? "Harmonious" : "Fund manager") : null, copySignedOn: (copy?.signed_on as string | null) ?? null, complete: copyLoaded && (marked || harmoniousCopy || sig.get(copy.id)?.state === "complete"), signature: copy ? sig.get(copy.id) ?? null : null } as any);
  }
  return out;
}

export async function outsideSubscriptionState(db: any, userId: string, input: { fundId: string; onboardingId: string }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  return { ...(await outsideSubscriptionStates(db, [input.onboardingId])).get(input.onboardingId)!, isHarmonious: role === "harmonious" };
}

export async function markOutsideSubscription(db: any, userId: string, input: { fundId: string; onboardingId: string; marked: boolean; signedOn?: string | null | undefined; note?: string | null | undefined }) {
  const role = await access(db, userId, input.fundId, input.onboardingId);
  if (input.marked) {
    if (!input.signedOn) throw new Error("Enter the date it was signed.");
    if (new Date(input.signedOn) > new Date()) throw new Error("The signed date can't be in the future.");
  } else if (!(input.note ?? "").trim()) throw new Error("Give a reason for undoing this.");
  const { data: ob } = await db.from("investor_onboardings").select("executed_snapshot").eq("id", input.onboardingId).maybeSingle();
  if (input.marked && ob?.executed_snapshot) throw new Error("This investor already signed on the platform.");
  const { error } = await db.from("outside_subscription_marks").insert({
    offering_id: input.fundId, onboarding_id: input.onboardingId, action: input.marked ? "marked" : "withdrawn",
    signed_on: input.marked ? input.signedOn : null, note: input.note?.trim() || null, actor_user_id: userId, actor_role: role,
  });
  if (error) throw new Error("This could not be saved.");
  await reconcileOutside(input.onboardingId, userId);
  return { ok: true };
}

export async function reconcileOutside(onboardingId: string, userId: string) {
  try {
    const { reconcileInvestmentReadiness } = await import("@/lib/investor-onboarding.server");
    await reconcileInvestmentReadiness(onboardingId, { actorUserId: userId, trigger: "outside_subscription" });
  } catch (e) { console.error("outside subscription reconcile", e); }
}

/** Fund-manager subscription uploads carry their own outside-signing mark; Harmonious copies already count on their own. */
export function shouldAutoMarkOutside(i: { kind: string; role: string; signedOnPlatform: boolean }) {
  return i.kind === "subscription_agreement" && i.role !== "harmonious" && !i.signedOnPlatform;
}
