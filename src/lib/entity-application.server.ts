/**
 * Business / trust verification application, completed by the entity itself.
 * Access: the profile owner, or an active trustee / authorized signer / control
 * person on that exact profile. Submitting only moves kyb_status to "review";
 * approval stays with Harmonious reviewers. Full tax IDs are encrypted and never returned.
 */
import { encryptTin } from "@/lib/irs-forms.server";
import { isEntityProfileType } from "@/lib/identity-model";
import { profileTaxIdType } from "./trust-tax-id";
import { applicationLocked, entityApplicationChecklist, missingItems, type EntityApplicationFacts } from "./entity-application-model";

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const blank = (v?: string | null) => (v && v.trim() ? v.trim() : null);
const MAX = 15 * 1024 * 1024;
const APPLICANT_ROLES = ["trustee", "authorized_signer", "control_person", "manager"];

async function applicant(userId: string, profileId: string) {
  const db = await admin();
  const { data: profile } = await db.from("investment_profiles").select("*").eq("id", profileId).maybeSingle();
  if (!profile || !isEntityProfileType(profile.profile_type)) throw new Error("That business or trust was not found.");
  if (profile.owner_user_id !== userId) {
    const { data: rels } = await db.from("investment_profile_relationships")
      .select("role, is_authorized_signer, persons!inner(user_id)").eq("profile_id", profileId).eq("amendment_contract_only", false).eq("status", "active").eq("persons.user_id", userId);
    const ok = ((rels ?? []) as any[]).some((r) => r.is_authorized_signer || APPLICANT_ROLES.includes(String(r.role)));
    if (!ok) throw new Error("That business or trust was not found.");
  }
  return { db, profile };
}

async function ensureEv(db: any, profileId: string) {
  const { data } = await db.from("entity_verifications").select("*").eq("profile_id", profileId).maybeSingle();
  if (data) return data;
  const ins = await db.from("entity_verifications").insert({ profile_id: profileId }).select("*").single();
  if (ins.error) throw new Error("The application couldn't be started. Please try again.");
  return ins.data;
}

async function log(db: any, profileId: string, actor: string, event: string, detail: Record<string, unknown> = {}) {
  await db.from("investment_profile_events").insert({ profile_id: profileId, actor_id: actor, event, detail });
}

async function people(db: any, profileId: string) {
  const { data } = await db.from("investment_profile_relationships")
    .select("id, role, is_authorized_signer, ownership_percent, persons(legal_first_name, legal_last_name, email, kyc_status)")
    .eq("profile_id", profileId).eq("status", "active");
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id as string, role: String(r.role), signer: !!r.is_authorized_signer, ownership: r.ownership_percent as number | null,
    name: [r.persons?.legal_first_name, r.persons?.legal_last_name].filter(Boolean).join(" ") || r.persons?.email || "Unnamed",
    identity: String(r.persons?.kyc_status ?? "not_started"),
  }));
}

/** Trust/formation papers already uploaded under the profile's Documents count toward the application (read-only here).
 *  Classification comes from business-documents.ts, the same reader the investor checklist uses. */
async function profileDocuments(db: any, profileId: string, profileType: string) {
  const { businessDocKind } = await import("@/lib/business-documents");
  const { data } = await db.from("investor_documents").select("id, file_name, doc_kind, storage_path, uploaded_at, review_status")
    .eq("investment_profile_id", profileId).neq("review_status", "rejected").order("uploaded_at", { ascending: true });
  const seen = new Set<string>();
  return ((data ?? []) as any[]).filter((r) => businessDocKind(r.doc_kind, profileType) && r.storage_path)
    .filter((r) => { const k = String(r.file_name).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

function facts(profile: any, ev: any, peopleCount: number, existingDocs = 0): EntityApplicationFacts {
  return {
    profileType: String(profile.profile_type), legalName: ev?.legal_name ?? profile.legal_name ?? null,
    jurisdiction: ev?.formation_jurisdiction ?? null, formationDate: ev?.formation_date ?? null, trustDate: ev?.trust_date ?? null,
    address: { line1: profile.address_line1, city: profile.city, region: profile.region, postal: profile.postal_code, country: profile.country },
    taxIdType: profile.tax_id_type ?? null, taxIdLast4: profile.tax_id_last4 ?? null,
    documentCount: (Array.isArray(ev?.formation_documents) ? ev.formation_documents.length : 0) + existingDocs, peopleCount,
  };
}

export async function getApplication(userId: string, profileId: string) {
  const { db, profile } = await applicant(userId, profileId);
  const { data: ev } = await db.from("entity_verifications").select("*").eq("profile_id", profileId).maybeSingle();
  const list = await people(db, profileId);
  const docs = await Promise.all(((ev?.formation_documents ?? []) as any[]).map(async (d) => {
    const { data } = await db.storage.from("investor-uploads").createSignedUrl(d.path, 600);
    return { name: String(d.name), path: String(d.path), uploadedAt: d.uploaded_at ?? null, url: data?.signedUrl ?? null, fromProfile: false, accepted: false };
  }));
  const existing = await profileDocuments(db, profileId, String(profile.profile_type));
  const existingDocs = await Promise.all(existing.map(async (r) => {
    const { data } = await db.storage.from("investor-uploads").createSignedUrl(r.storage_path, 600);
    return { name: String(r.file_name), path: `doc:${r.id}`, uploadedAt: r.uploaded_at ?? null, url: data?.signedUrl ?? null, fromProfile: true, accepted: r.review_status === "accepted" };
  }));
  const f = facts(profile, ev, list.length, existingDocs.length);
  return {
    profile: {
      id: profile.id as string, type: String(profile.profile_type), label: profile.display_label ?? profile.legal_name ?? "Business",
      legalName: f.legalName ?? "", address1: profile.address_line1 ?? "", address2: profile.address_line2 ?? "", city: profile.city ?? "",
      region: profile.region ?? "", postal: profile.postal_code ?? "", country: profile.country ?? "", phone: profile.phone ?? "",
      taxIdType: profile.tax_id_type ?? null, taxIdLast4: profile.tax_id_last4 ?? null,
    },
    formation: {
      entityType: ev?.entity_type ?? "", jurisdiction: ev?.formation_jurisdiction ?? "", formationDate: ev?.formation_date ?? "",
      trustType: ev?.trust_type ?? "", trustDate: ev?.trust_date ?? "",
    },
    status: {
      kyb: String(ev?.kyb_status ?? "not_started"), screening: String(ev?.entity_aml_status ?? "not_started"),
      submittedAt: ev?.submitted_at ?? null, verifiedAt: ev?.verified_at ?? null, expiresAt: ev?.expires_at ?? null,
      reviewNotes: ev?.kyb_status === "declined" ? (ev?.review_notes ?? null) : null,
    },
    locked: applicationLocked(ev?.kyb_status),
    checklist: entityApplicationChecklist(f),
    documents: [...existingDocs, ...docs], people: list,
  };
}

export type DraftInput = {
  profileId: string; legal_name?: string | undefined; entity_type?: string | undefined; formation_jurisdiction?: string | undefined;
  formation_date?: string | undefined; trust_type?: string | undefined; trust_date?: string | undefined;
  address_line1?: string | undefined; address_line2?: string | undefined; city?: string | undefined; region?: string | undefined;
  postal_code?: string | undefined; country?: string | undefined; phone?: string | undefined;
  ein?: string | undefined;
};

/** Save without submitting. Blank fields never erase saved details; the EIN can be added once, never replaced here. */
export async function saveDraft(userId: string, d: DraftInput) {
  const { db, profile } = await applicant(userId, d.profileId);
  const ev = await ensureEv(db, d.profileId);
  if (applicationLocked(ev.kyb_status)) throw new Error("This application has been submitted. Message Harmonious to change it.");
  for (const k of ["formation_date", "trust_date"] as const) if (blank(d[k]) && !/^\d{4}-\d{2}-\d{2}$/.test(d[k]!.trim())) throw new Error("Use a full date.");

  const evPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of ["legal_name", "entity_type", "formation_jurisdiction", "formation_date", "trust_type", "trust_date"] as const) {
    const v = blank(d[k]); if (v) evPatch[k] = v;
  }
  const pPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const k of ["address_line1", "address_line2", "city", "region", "postal_code", "country", "phone"] as const) {
    const v = blank(d[k]); if (v) pPatch[k] = v;
  }
  if (evPatch["legal_name"]) pPatch["legal_name"] = evPatch["legal_name"];

  const tin = (d.ein ?? "").replace(/\D/g, "");
  if (tin) {
    if (tin.length !== 9) throw new Error("The EIN must be 9 digits.");
    if (profile.tax_id_last4) throw new Error("A tax ID is already on file. Message Harmonious to change it.");
    const type = profileTaxIdType(profile.profile_type, "ein", profile.tax_id_type, tin);
    const enc = await encryptTin(tin);
    const { error } = await db.rpc("store_profile_tax_id", { _profile: d.profileId, _ciphertext: enc.ciphertext, _iv: enc.iv, _key_version: enc.keyVersion, _actor: userId });
    if (error) throw new Error("The EIN couldn't be stored securely.");
    pPatch["tax_id_type"] = type; pPatch["tax_id_last4"] = tin.slice(-4);
    await (await import("@/lib/account-connect.server")).recordProfileTin(d.profileId, tin).catch((e) => console.error("[entity-application] tax ID match skipped", (e as Error).message));
  }
  const a = await db.from("entity_verifications").update(evPatch).eq("id", ev.id);
  const b = await db.from("investment_profiles").update(pPatch).eq("id", d.profileId);
  if (a.error || b.error) throw new Error("Your details couldn't be saved. Please try again.");
  await log(db, d.profileId, userId, "entity_application_saved", { ein_added: !!tin, fields: [...Object.keys(evPatch), ...Object.keys(pPatch)].filter((k) => k !== "updated_at") });
  return { ok: true };
}

const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(0, 120);

/** Keep every investment's saved checklist on this profile in step with the documents just changed. */
async function refreshChecklist(profileId: string, trigger: string) {
  const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server");
  await reconcileReadinessForSubjects({ investmentProfileId: profileId }, trigger).catch((e) => console.error("[entity-application] checklist refresh failed", (e as Error).message));
}

export async function uploadDocument(userId: string, d: { profileId: string; fileName: string; contentType: string; base64: string }) {
  const { db } = await applicant(userId, d.profileId);
  const ev = await ensureEv(db, d.profileId);
  if (applicationLocked(ev.kyb_status)) throw new Error("This application has been submitted. Message Harmonious to add documents.");
  const bytes = Buffer.from(d.base64, "base64");
  if (bytes.length > MAX) throw new Error("Files must be 15 MB or smaller.");
  const name = safeName(d.fileName);
  const path = `profiles/${d.profileId}/formation/${crypto.randomUUID()}/${name}`;
  const up = await db.storage.from("investor-uploads").upload(path, bytes, { contentType: d.contentType || "application/octet-stream" });
  if (up.error) throw new Error("The file couldn't be uploaded.");
  const doc = { name, path, uploaded_at: new Date().toISOString(), uploaded_by: userId };
  const r = await db.from("entity_verifications").update({ formation_documents: [...(ev.formation_documents ?? []), doc] }).eq("id", ev.id);
  if (r.error) throw new Error("The file uploaded but couldn't be attached. Please try again.");
  await log(db, d.profileId, userId, "formation_document_uploaded", { name });
  await refreshChecklist(d.profileId, "entity_document_uploaded");
  return { ok: true };
}

export async function removeDocument(userId: string, d: { profileId: string; path: string }) {
  const { db } = await applicant(userId, d.profileId);
  const ev = await ensureEv(db, d.profileId);
  if (applicationLocked(ev.kyb_status)) throw new Error("Documents can't be removed once submitted.");
  await db.from("entity_verifications").update({ formation_documents: (ev.formation_documents ?? []).filter((x: any) => x.path !== d.path) }).eq("id", ev.id);
  // File stays in storage for the record; only unlinked.
  await log(db, d.profileId, userId, "formation_document_removed", { path: d.path });
  await refreshChecklist(d.profileId, "entity_document_removed");
  return { ok: true };
}

/** Submit for Harmonious review once complete. Screening runs automatically; it never approves the business. */
export async function submitApplication(userId: string, profileId: string) {
  const { db, profile } = await applicant(userId, profileId);
  const ev = await ensureEv(db, profileId);
  if (applicationLocked(ev.kyb_status)) return { status: String(ev.kyb_status), screening: String(ev.entity_aml_status ?? "not_started") };
  const list = await people(db, profileId);
  const existing = await profileDocuments(db, profileId, String(profile.profile_type));
  const missing = missingItems(facts(profile, ev, list.length, existing.length));
  if (missing.length) throw new Error(`Still needed: ${missing.join(", ")}.`);

  const now = new Date().toISOString();
  let screening: string = ev.entity_aml_status ?? "not_started";
  try {
    const { screenEntityName } = await import("@/lib/prior-verification.server");
    screening = await screenEntityName(String(ev.legal_name ?? profile.legal_name), profile.country ?? ev.formation_jurisdiction ?? null);
  } catch (e) { console.error("[entity-application] screening deferred", (e as Error).message); }

  const { error } = await db.from("entity_verifications").update({
    preparation_actor_id: userId, kyb_status: "review", submitted_at: now, updated_at: now,
    ...(screening !== (ev.entity_aml_status ?? "not_started") ? { entity_aml_status: screening, screened_at: now } : {}),
    address_line1: profile.address_line1, address_line2: profile.address_line2, city: profile.city,
    region: profile.region, postal_code: profile.postal_code, country: profile.country,
    tax_id_last4: profile.tax_id_type === "ein" ? profile.tax_id_last4 : null,
    entity_type: ev.entity_type ?? profile.profile_type,
    formation_documents: [
      ...(ev.formation_documents ?? []),
      ...existing.filter((r) => !(ev.formation_documents ?? []).some((x: any) => x.path === r.storage_path))
        .map((r) => ({ name: r.file_name, path: r.storage_path, uploaded_at: r.uploaded_at, source_document_id: r.id })),
    ],
  }).eq("id", ev.id).eq("updated_at", ev.updated_at).neq("kyb_status", "approved").select("id").single();
  if (error) throw new Error("The application couldn't be submitted. Please try again.");
  await log(db, profileId, userId, "entity_application_submitted", { screening });
  // The registry lookup runs once on the next scheduled pass and adds evidence.
  const checks = await import("@/lib/entity-check.server");
  await checks.queueCompanyLookup(profileId, userId);
  // With its document, tax number and a clean screening on file, the company check approves by itself.
  const auto = await checks.autoApproveCompanyIfReady(profileId, { actor: userId, trigger: "entity_application_submitted" });
  const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
  // Nobody is asked to confirm a check that already approved by itself.
  if (!auto.approved) await notifyVerificationConfirmation({
    check: "KYB",
    status: "review",
    ref: `${ev.id}:submitted:${now}`,
    subjectName: String(ev.legal_name ?? profile.legal_name ?? "").trim() || null,
    subjectProfileId: profileId,
    subjectUserId: profile.owner_user_id ?? userId,
    path: profile.owner_user_id ? `/ops/investors/${encodeURIComponent(profile.owner_user_id)}?tab=profiles` : null,
  }).catch(() => {});
  return { status: "review", screening };
}
