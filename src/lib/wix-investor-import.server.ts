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
  const copies = ids.length ? await db.from("prior_signed_documents").select("onboarding_id, note, signed_on").in("onboarding_id", ids) : { data: [], error: null };
  if (copies.error) throw new Error("Couldn't check signed copies already copied from Wix. Try again.");
  const copiedNotes = new Map<string, { note: string; signedOn: string | null }[]>();
  for (const c of (copies.data ?? []) as any[]) copiedNotes.set(c.onboarding_id, [...(copiedNotes.get(c.onboarding_id) ?? []), { note: c.note, signedOn: c.signed_on ?? null }]);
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
    const previous = copiedNotes.get(onboardingByWix.get(w.wixId) ?? "") ?? [];
    return { wixId: w.wixId, name: w.entityName || w.fullName || "Unnamed investor", email: contact.email, secondaryEmail: contact.secondaryEmail || null, phone, address,
      committedCents: w.committedCents, receivedCents: w.receivedCents, imported: done.has(w.wixId), issue, needsContactName: Boolean(suggested), suggestedContact: suggested,
      ...copiedState(signedFiles, copiedNotes.get(onboardingByWix.get(w.wixId) ?? "") ?? []),
      taxFileNames: taxFiles.map((doc) => doc.fileName), taxDocs: taxFiles.length,
      taxCopied: taxFiles.length > 0 && taxFiles.every((doc) => previous.some((c) => c.note === `Copied tax form from Wix (${doc.ugdId})`)),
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
    const { access, recordPriorDoc } = await import("@/lib/prior-signed-documents.server");
    await access(db, userId, input.offeringId, onboardingId);
    const docs = wixTaxDocs(row.data.details ?? {});
    const existing = await db.from("prior_signed_documents").select("note").eq("onboarding_id", onboardingId);
    if (existing.error) throw new Error("Couldn't check earlier tax copies. Nothing was copied.");
    const have = new Set((existing.data ?? []).map((d: { note: string | null }) => d.note));
    let copied = 0; let alreadyPresent = 0; let failed = 0;
    for (const doc of docs) {
      const note = `Copied tax form from Wix (${doc.ugdId})`;
      if (have.has(note)) {
        alreadyPresent++;
        // Earlier copies may predate the Investor documents & tax forms entry: add it once, never twice.
        try { if (!(await hasTaxUpload(db, onboardingId, doc.fileName))) await addTaxUpload(db, userId, onboardingId, doc.fileName, () => fetchWixPdf(doc.url)); } catch { /* the signed copy is already retained */ }
        continue;
      }
      try {
        const bytes = await fetchWixPdf(doc.url);
        const path = `prior-imports/${input.offeringId}/${onboardingId}/${crypto.randomUUID()}-${doc.fileName}`;
        const upload = await db.storage.from("signed-documents").upload(path, bytes, { contentType: "application/pdf", upsert: false });
        if (upload.error) throw new Error("upload failed");
        const saved = await recordPriorDoc(db, userId, { fundId: input.offeringId, onboardingId, path, fileName: doc.fileName,
          kind: "tax_form", title: "Signed W-9 or W-8", signedOn: new Date().toISOString().slice(0, 10), dateUnconfirmed: true, note });
        const check = await db.from("prior_signed_documents").select("id").eq("id", saved.id).eq("onboarding_id", onboardingId).maybeSingle();
        if (check.error || !check.data) throw new Error("readback failed");
        have.add(note); copied++;
        try { if (!(await hasTaxUpload(db, onboardingId, doc.fileName))) await addTaxUpload(db, userId, onboardingId, doc.fileName, async () => bytes); } catch { /* retained under signed documents */ }
      } catch {
        // A save can fail after inserting evidence: retain the private file rather than risk deleting a referenced copy.
        failed++;
      }
    }
    return { onboardingId, copied, alreadyPresent, failed, missing: docs.length === 0 };
  });
}

const safeTaxName = (name: string) => name.replace(/[^\w.\- ]+/g, "_").slice(0, 120);

async function hasTaxUpload(db: any, onboardingId: string, fileName: string) {
  const r = await db.from("investor_documents").select("id").eq("onboarding_id", onboardingId).eq("doc_kind", "tax_form").eq("file_name", safeTaxName(fileName)).limit(1);
  if (r.error) throw new Error("check failed");
  return (r.data ?? []).length > 0;
}

/** Lists the copied form under Investor documents & tax forms as "Signed W-9 or W-8", awaiting the usual review. */
async function addTaxUpload(db: any, userId: string, onboardingId: string, fileName: string, readBytes: () => Promise<any>) {
  const { data: ob } = await db.from("investor_onboardings").select("id, offering_id, investor_user_id, application_id, investment_profile_id, person_id, removed_at").eq("id", onboardingId).maybeSingle();
  if (!ob || ob.removed_at || !ob.investment_profile_id) return;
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
