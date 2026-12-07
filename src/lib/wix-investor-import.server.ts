import { effectiveWixFundId, latestAssociations, type WixAssociation } from "@/lib/wix-association-model";
import { wixInvestorDraft, suggestContactName, NAME_REVIEW, type ContactName, wixSignedDocs, wixSignedOn, wixTaxDocs, type WixImportSource } from "@/lib/wix-investor-import-model";
import { wixContact, wixName } from "@/lib/wix-contact-sync-model";
import { formProfileType } from "@/lib/investor-record-model";
import { syncWixReceipt } from "./wix-receipt.server";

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

const partyKey = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ");

/**
 * Reuses only a canonical exact email + legal-name match. Every imported address
 * is checked, including copy-only secondary emails; conflicts stop for staff review.
 */
async function existingImportIdentity(db: any, w: WixImportSource, draft: ReturnType<typeof wixInvestorDraft>) {
  const all = wixContact(w).emails;
  if (!all.length) return { personId: null, profileId: null, email: null, secondaryEmail: null, reused: false };
  const { resolvePersonServer } = await import("@/lib/person-resolution.server");
  const checked = await Promise.all(all.map(async (email) => ({ email, r: await resolvePersonServer({ email, firstName: draft.person.firstName, lastName: draft.person.lastName }) })));
  // Joint rows share the co-owner's address (Jill's email on Kyle's row): an email already belonging to a differently named
  // person stays with that person and is left off this one, never linked or merged.
  const kept = checked.filter((c) => !(draft.profile.type === "joint" && c.r.outcome === "conflict" && !c.r.hits.some((h) => h.signals.includes("name"))));
  const emails = kept.map((c) => c.email);
  const resolutions = kept.map((c) => c.r);
  if (!emails.length) return { personId: null, profileId: null, email: null, secondaryEmail: null, reused: false };
  const exactIds = [...new Set(resolutions.map((r) => r.personId).filter((id): id is string => Boolean(id)))];
  const candidateIds = new Set(resolutions.flatMap((r) => r.candidateIds));
  if (exactIds.length > 1 || (exactIds.length === 1 && [...candidateIds].some((id) => id !== exactIds[0])) || (!exactIds.length && candidateIds.size > 0)) {
    throw new Error("Review the existing investor matches before importing; no person was linked or created.");
  }
  const email = emails[0];
  if (!email) throw new Error("Review the imported email addresses first.");
  if (!exactIds.length) return { personId: null, profileId: null, email, secondaryEmail: emails[1] ?? null, reused: false };
  const personId = exactIds[0];
  if (!personId) throw new Error("Review the existing investor first.");
  const [{ data: person, error: personError }, { data: profiles, error: profileError }] = await Promise.all([
    db.from("persons").select("id, email, secondary_email").eq("id", personId).maybeSingle(),
    db.from("investment_profiles").select("id, person_id, legal_name, profile_type").eq("person_id", personId).limit(1000),
  ]);
  if (personError || profileError || !person || profiles?.length === 1000) throw new Error("Couldn't verify the existing investor. Nothing was imported.");
  const knownEmails = [person.email, person.secondary_email].filter(Boolean).map((email: string) => email.toLowerCase());
  const missing = emails.filter((email) => !knownEmails.includes(email));
  if (missing.length > (person.secondary_email ? 0 : 1)) throw new Error("Review this person's email addresses before importing; no existing contact details were replaced.");
  const matching = (profiles ?? []).filter((profile: any) => partyKey(profile.legal_name) === partyKey(draft.profile.legalName) && formProfileType(profile.profile_type) === draft.profile.type);
  if (matching.length > 1) throw new Error("Review the existing investing profiles before importing; no profile was chosen automatically.");
  return { personId, profileId: matching[0]?.id ?? null, email, secondaryEmail: missing[0] ?? null, reused: true };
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
    db.from("investor_onboarding_events").select("detail, onboarding_id").eq("offering_id", input.offeringId).eq("event", EVENT).order("created_at", { ascending: false }).limit(5000),
  ]);
  if (own.error || moved.error || events.error || own.data?.length === 2000 || moved.data?.length === 2000 || events.data?.length === 5000) throw new Error("Couldn't read the complete import list. Try again or ask Operations to review.");
  const done = new Set((events.data ?? []).map((e: any) => e.detail?.wixId));
  const onboardingByWix = new Map<string, string>((events.data ?? []).map((e: any) => [String(e.detail?.wixId), String(e.onboarding_id)]));
  const ids = [...new Set(onboardingByWix.values())];
  const [copies, taxUploads] = await Promise.all([
    ids.length ? db.from("prior_signed_documents").select("id, onboarding_id, note, signed_on, document_kind, replaces_id").in("onboarding_id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? db.from("investor_documents").select("onboarding_id, file_name").in("onboarding_id", ids).eq("doc_kind", "tax_form") : Promise.resolve({ data: [], error: null }),
  ]);
  if (copies.error || taxUploads.error) throw new Error("Couldn't check documents already copied from Wix. Try again.");
  const copiedNotes = new Map<string, { id: string; note: string; signedOn: string | null; kind: string; replacesId: string | null }[]>();
  for (const c of (copies.data ?? []) as any[]) copiedNotes.set(c.onboarding_id, [...(copiedNotes.get(c.onboarding_id) ?? []), { id: c.id, note: c.note, signedOn: c.signed_on ?? null, kind: c.document_kind, replacesId: c.replaces_id ?? null }]);
  const uploadedTaxNames = new Map<string, Set<string>>();
  for (const d of (taxUploads.data ?? []) as any[]) uploadedTaxNames.set(d.onboarding_id, new Set([...(uploadedTaxNames.get(d.onboarding_id) ?? []), d.file_name]));
  const replaced = new Set((copies.data ?? []).map((c: any) => c.replaces_id).filter(Boolean));
  const withdrawn = await (await import("@/lib/prior-signed-documents.server")).withdrawnPriorDocIds(db, ids);
  const unique = new Map<string, any>([...(own.data ?? []), ...(moved.data ?? [])].map((r: any) => [r.wix_id, r]));
  const rows = [...unique.values()].filter((r) => effectiveWixFundId(r.wix_fund_id, assignments.get(r.wix_id)) === input.wixFundId).map((r) => {
    const w = source(r);
    const contact = wixContact(w);
    let issue: string | null = null;
    let phone = ""; let address = "";
    try { const d = wixInvestorDraft(w, input.offeringId); phone = d.person.phone ?? ""; address = [d.person.addressLine1, d.person.city, d.person.region, d.person.postalCode, d.person.country].filter(Boolean).join(", "); }
    catch (e) { issue = (e as Error).message; }
    const suggested = issue === NAME_REVIEW && w.entityName?.trim() && !wixName(w) ? suggestContactName(w.entityName) ?? { first: "", last: "" } : null;
    const signedFiles = wixSignedDocs(w.details as Record<string, unknown>);
    const taxFiles = wixTaxDocs(w.details as Record<string, unknown>);
    const onboardingId = onboardingByWix.get(w.wixId) ?? "";
    const previous = copiedNotes.get(onboardingId) ?? [];
    const uploaded = uploadedTaxNames.get(onboardingId) ?? new Set<string>();
    const legacyTaxCopy = (doc: { ugdId: string }) => previous.some((c) => c.kind === "tax_form" && c.note === `Copied tax form from Wix (${doc.ugdId})` && !replaced.has(c.id) && !withdrawn.has(c.id));
    return { wixId: w.wixId, name: w.entityName || w.fullName || "Unnamed investor", email: contact.email, secondaryEmail: contact.secondaryEmail || null, phone, address,
      committedCents: w.committedCents, receivedCents: w.receivedCents, imported: done.has(w.wixId), issue, needsContactName: Boolean(suggested), suggestedContact: suggested,
      ...copiedState(signedFiles, previous),
      taxFileNames: taxFiles.map((doc) => doc.fileName), taxDocs: taxFiles.length,
      taxCopied: taxFiles.length > 0 && taxFiles.every((doc) => uploaded.has(safeTaxName(doc.fileName))),
      taxCleanup: taxFiles.some(legacyTaxCopy),
      signedFileNames: signedFiles.map((doc) => doc.fileName),
      signedDocs: signedFiles.length, wixDocStatus: String((w.details as any)?.fundDocumentStatus ?? "") };
  });
  return { offeringId: input.offeringId, fundName: name, rows };
}

/** Which Wix signed files are already copied for this investor, and the signed date recorded on them. */
function copiedState(docs: { ugdId: string }[], copies: { note: string; signedOn: string | null }[]) {
  const done = copies.filter((c) => docs.some((d) => c.note === `Copied from Wix (${d.ugdId})`));
  return { signedCopied: docs.length > 0 && done.length >= docs.length, copiedSignedOn: done.map((c) => c.signedOn).find(Boolean) ?? null };
}

/** One investor per call keeps the Worker request bounded. A durable source event protects retries. */
export async function importInvestor(userId: string, input: { wixFundId: string; offeringId: string; wixId: string; mode?: "import" | "copies" | "receipts"; contactName?: ContactName }) {
  await (await import("@/lib/investor-onboarding.server")).assertStaff(userId);
  const { withPersonCreationLock } = await import("@/lib/person-resolution.server");
  return withPersonCreationLock({ fullName: `Wix import ${input.offeringId} ${input.wixId}` }, async () => {
    const { db, assignments } = await linkedFund(input.wixFundId, input.offeringId);
    const priorId = await imported(db, input.offeringId, input.wixId);
    const r = await stagingRow(db, input.wixId);
    if (r.error || !r.data || effectiveWixFundId(r.data.wix_fund_id, assignments.get(input.wixId)) !== input.wixFundId) throw new Error("This investor is no longer assigned to that fund. Refresh first.");
    const w = source(r.data);
    if (priorId) return { onboardingId: priorId, alreadyImported: true,
      ...(input.mode === "copies" ? { receivedAmountCents: null, receivedAppliedCents: 0, receivedFundingStatus: null } : await syncWixReceipt(db, userId, { ...input, onboardingId: priorId, receivedCents: w.receivedCents })),
      ...(input.mode === "receipts" ? { docsAttached: 0, docsMissing: false, docError: null, signedDate: null } : await attachSignedDocs(db, userId, input.offeringId, priorId, w.details as Record<string, unknown>)) };
    if (input.mode === "copies" || input.mode === "receipts") throw new Error("Import this investor before syncing existing records.");
    const draft = wixInvestorDraft(w, input.offeringId, input.contactName);
    const existing = await existingImportIdentity(db, w, draft);
    const { createInvestor } = await import("@/lib/investor-record.server");
    const created = await createInvestor(userId, { ...draft, personId: existing.personId, profileId: existing.profileId,
      person: (({ email: _e, secondaryEmail: _s, ...rest }) => ({ ...rest, ...(existing.email ? { email: existing.email } : {}), ...(existing.secondaryEmail ? { secondaryEmail: existing.secondaryEmail } : {}) }))(draft.person) });
    if (!created.onboardingId) throw new Error("The investor couldn't be saved.");
    // Retain source evidence separately from the explicitly applied historical receipt.
    const saved = await db.from("investor_onboarding_events").insert({ onboarding_id: created.onboardingId, offering_id: input.offeringId,
      event: EVENT, actor_user_id: userId, actor_role: "harmonious",
      detail: { wixId: input.wixId, wixFundId: input.wixFundId, commitmentCents: w.committedCents, receivedCents: w.receivedCents, historicalReviewRequired: true,
        ...(input.contactName ? { contactNameConfirmedByStaff: true } : {}),
        ...(existing.reused ? { existingPersonReused: true, existingProfileReused: Boolean(existing.profileId) } : {}) } });
    if (saved.error) throw new Error("The investor was saved, but the import receipt wasn't. Ask Operations to review before retrying.");
    const readback = await db.from("investor_onboardings").select("id").eq("id", created.onboardingId).eq("offering_id", input.offeringId).maybeSingle();
    if (readback.error || !readback.data) throw new Error("The import was recorded, but couldn't be read back. Refresh before retrying.");
    return { onboardingId: created.onboardingId, alreadyImported: false,
      ...(await syncWixReceipt(db, userId, { ...input, onboardingId: created.onboardingId, receivedCents: w.receivedCents })),
      ...(await attachSignedDocs(db, userId, input.offeringId, created.onboardingId, w.details as Record<string, unknown>)) };
  });
}
const stagingRow = (db: any, wixId: string) => db.from("wix_investment_staging").select("wix_id, wix_fund_id, full_name, entity_name, email, committed_cents, received_cents, details").eq("wix_id", wixId).maybeSingle();
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_HOPS = 3;

/**
 * Copies the Wix "Signed Fund Documents" PDFs into the canonical prior signed-document engine
 * (recordPriorDoc) as subscription agreements. Repeats skip copies already loaded for the same Wix file.
 * A failed copy never undoes the investor; it is reported so staff can upload it by hand.
 */
export async function attachSignedDocs(db: any, userId: string, offeringId: string, onboardingId: string, details: Record<string, unknown>) {
  const docs = wixSignedDocs(details);
  if (!docs.length) return { docsAttached: 0, docsMissing: true, docError: null as string | null, signedDate: null as string | null };
  const existing = await db.from("prior_signed_documents").select("note").eq("onboarding_id", onboardingId);
  if (existing.error) return { docsAttached: 0, docsMissing: false, docError: "Couldn't check earlier signed copies.", signedDate: null as string | null };
  const have = new Set(((existing.data ?? []) as any[]).map((d) => d.note));
  const { recordPriorDoc } = await import("@/lib/prior-signed-documents.server");
  let attached = 0; let docError: string | null = null; let signedDate: string | null = null;
  for (const d of docs) {
    const note = `Copied from Wix (${d.ugdId})`;
    if (have.has(note)) { attached++; continue; }
    try {
      const bytes = await fetchWixPdf(d.url);
      const label = (await import("@/lib/wix-investor-import-model")).wixSignedDocKind(d.fileName);
      const read = await (await import("@/lib/wix-signed-date.server")).readSubscriberSignedDate(bytes, d.fileName);
      if (read && label.kind === "subscription_agreement") signedDate = read;
      const path = `prior-imports/${offeringId}/${onboardingId}/${crypto.randomUUID()}-${d.fileName}`;
      const up = await db.storage.from("signed-documents").upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (up.error) throw new Error("storage upload failed");
      await recordPriorDoc(db, userId, { fundId: offeringId, onboardingId, path, fileName: d.fileName, kind: label.kind,
        title: label.title, signedOn: read ?? wixSignedOn(details), dateUnconfirmed: !read, note });
      attached++;
    } catch (e) {
      console.error("wix signed copy skipped", d.ugdId, (e as Error).message);
      docError = "The signed agreement couldn't be copied from Wix. Upload it on the investor's record.";
    }
  }
  return { docsAttached: attached, docsMissing: false, docError, signedDate };
}

/**
 * The edge runtime refuses the "error" redirect mode outright, so redirects are followed by hand.
 * Every hop is checked against Wix's own document host: a staged reference can never point
 * this fetch at an internal service, and a file that never arrives is reported, not guessed at.
 */
function wixDeliveryUrl(raw: string, from: string) {
  const next = new URL(raw, from);
  const host = next.hostname.toLowerCase();
  if (next.protocol !== "https:" || !(host === "wixstatic.com" || host.endsWith(".wixstatic.com"))) {
    throw new Error("Wix pointed the signed file at a host outside Wix's own document service.");
  }
  return next.toString();
}

export async function fetchWixPdf(url: string) {
  let target = wixDeliveryUrl(url, url);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const res = await fetch(target, { redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`Wix returned ${res.status} without a delivery address`);
      target = wixDeliveryUrl(location, target);
      continue;
    }
    if (!res.ok) throw new Error(`Wix returned ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new Error("file is over 25 MB");
    if (String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF") throw new Error("file isn't a PDF");
    return bytes;
  }
  throw new Error("Wix redirected too many times");
}

/** Preview only: reads the subscriber's signed date from one investor's Wix PDF. Saves nothing; import re-reads it. */
export async function previewSignedDate(userId: string, input: { wixFundId: string; offeringId: string; wixId: string }) {
  await (await import("@/lib/investor-onboarding.server")).assertStaff(userId);
  const { db, assignments } = await linkedFund(input.wixFundId, input.offeringId);
  const r = await stagingRow(db, input.wixId);
  if (r.error || !r.data || effectiveWixFundId(r.data.wix_fund_id, assignments.get(input.wixId)) !== input.wixFundId) throw new Error("This investor is no longer assigned to that fund.");
  const doc = (await import("@/lib/wix-investor-import-model")).wixSignedDateDoc(wixSignedDocs(r.data.details ?? {}));
  if (!doc) return { signedDate: null as string | null };
  try { return { signedDate: await (await import("@/lib/wix-signed-date.server")).readSubscriberSignedDate(await fetchWixPdf(doc.url), doc.fileName) }; }
  catch { return { signedDate: null as string | null }; }
}

/** Explicit document-only action for an already imported investor; never touches receipts or identifiers. */
export async function syncTaxDocuments(userId: string, input: { wixFundId: string; offeringId: string; wixId: string }) {
  await (await import("@/lib/investor-onboarding.server")).assertStaff(userId);
  const { withPersonCreationLock } = await import("@/lib/person-resolution.server");
  return withPersonCreationLock({ fullName: `Wix import ${input.offeringId} ${input.wixId}` }, async () => {
    const { db, assignments } = await linkedFund(input.wixFundId, input.offeringId);
    const row = await stagingRow(db, input.wixId);
    if (row.error || !row.data || effectiveWixFundId(row.data.wix_fund_id, assignments.get(input.wixId)) !== input.wixFundId) throw new Error("This investor is no longer assigned to that fund. Refresh first.");
    const onboardingId = await imported(db, input.offeringId, input.wixId);
    if (!onboardingId) throw new Error("Import this investor before copying their tax forms.");
    const { access, setPriorDocWithdrawn, withdrawnPriorDocIds } = await import("@/lib/prior-signed-documents.server");
    await access(db, userId, input.offeringId, onboardingId);
    const docs = wixTaxDocs(row.data.details ?? {});
    const [existingUploads, existingPrior] = await Promise.all([
      db.from("investor_documents").select("file_name").eq("onboarding_id", onboardingId).eq("doc_kind", "tax_form"),
      db.from("prior_signed_documents").select("id, note, document_kind, replaces_id").eq("onboarding_id", onboardingId).eq("document_kind", "tax_form"),
    ]);
    if (existingUploads.error || existingPrior.error) throw new Error("Couldn't check earlier tax copies. Nothing was copied.");
    const have = new Set((existingUploads.data ?? []).map((d: { file_name: string }) => d.file_name));
    const replaced = new Set((existingPrior.data ?? []).map((d: { replaces_id: string | null }) => d.replaces_id).filter(Boolean));
    const withdrawn = await withdrawnPriorDocIds(db, [onboardingId]);
    let copied = 0; let alreadyPresent = 0; let failed = 0; let duplicatesRemoved = 0; let duplicatesRemaining = 0;
    for (const doc of docs) {
      const safeName = safeTaxName(doc.fileName);
      if (have.has(safeName)) alreadyPresent++;
      else {
        try {
          await addTaxUpload(db, userId, onboardingId, doc.fileName, () => fetchWixPdf(doc.url));
          have.add(safeName); copied++;
        } catch {
          // Keep an earlier signed copy available if the manual-style upload could not be saved.
          failed++; continue;
        }
      }
      // Tax forms belong only with investor uploads. Retire just this exact legacy Wix tax entry;
      // its private file, metadata and reasoned withdrawal remain available for audit.
      const legacy = (existingPrior.data ?? []).filter((d: any) => d.document_kind === "tax_form" && d.note === `Copied tax form from Wix (${doc.ugdId})` && !replaced.has(d.id) && !withdrawn.has(d.id));
      for (const old of legacy) {
        try {
          await setPriorDocWithdrawn(db, userId, { fundId: input.offeringId, onboardingId, documentId: old.id, withdrawn: true, reason: "Moved to Investor documents & tax forms" });
          duplicatesRemoved++;
        } catch (e) {
          console.error("wix tax duplicate cleanup failed", old.id, (e as Error).message);
          duplicatesRemaining++;
        }
      }
    }
    return { onboardingId, copied, alreadyPresent, failed, duplicatesRemoved, duplicatesRemaining, missing: docs.length === 0 };
  });
}

const safeTaxName = (name: string) => name.replace(/[^\w.\- ]+/g, "_").slice(0, 120);

/** Saves only as a manual-style investor upload, awaiting the usual W-9/W-8 review. */
async function addTaxUpload(db: any, userId: string, onboardingId: string, fileName: string, readBytes: () => Promise<any>) {
  const { data: ob } = await db.from("investor_onboardings").select("id, offering_id, investor_user_id, application_id, investment_profile_id, person_id, removed_at").eq("id", onboardingId).maybeSingle();
  if (!ob || ob.removed_at) throw new Error("investment unavailable");
  if (!ob.investment_profile_id) throw new Error("investing profile required");
  const safe = safeTaxName(fileName);
  const bytes = await readBytes();
  const owner = ob.investor_user_id ?? userId;
  const path = `${owner}/onboarding/${ob.id}/${crypto.randomUUID()}-${safe}`;
  const up = await db.storage.from("investor-uploads").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error("upload failed");
  const { error } = await db.from("investor_documents").insert({ onboarding_id: ob.id, application_id: ob.application_id, offering_id: ob.offering_id, user_id: owner,
    investment_profile_id: ob.investment_profile_id, storage_path: path, file_name: safe, doc_kind: "tax_form", uploaded_by: userId, uploaded_by_role: "harmonious",
    prepared_for_person_id: ob.investor_user_id ? null : ob.person_id });
  if (error) { await db.storage.from("investor-uploads").remove([path]); throw new Error("save failed"); }
  try { const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server"); await reconcileReadinessForSubjects({ investmentProfileId: ob.investment_profile_id }, "profile_document_uploaded"); } catch { /* readiness refreshes on next change */ }
}
