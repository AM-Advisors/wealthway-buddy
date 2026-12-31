/**
 * Company check for investing companies, funds and trusts with their own tax ID.
 * Lookup first (registry search + retrieval from details on file), then a full check by link
 * only when a reviewer asks for it. Every result is kept as history in entity_check_results.
 * Authority: Harmonious staff or that exact fund's managers (assertOnboardingAccess); investors never read this.
 * A result is evidence. The one automatic approval is autoApproveCompanyIfReady (rule: autoApproval in the model);
 * anything it does not approve waits for a person in decideEntityVerification.
 */
import { assertOnboardingAccess } from "@/lib/investor-onboarding.server";
import {
  METHOD_LABEL, STATUS_LABEL, candidatesFromSearch, compareTold, hasResultData, latestWithRegistry, linkStatus, nextStatus,
  AUTO_APPROVAL_NOTE, autoApproval, companyChecklist, normalizeCompanyName, pickCandidate, projectCompanyCheck, registryCountryCode, registryFlags, resendDecision, usStateCode,
  type CheckMethod, type CheckStatus, type CheckSummary, type RegistryCandidate, type ToldDetails,
} from "@/lib/entity-check-model";
import { lookupEligibility, trustPath, TRUST_PATH_LABEL } from "@/lib/investing-party-model";
import { ownersApply } from "@/lib/entity-owners";
import { PERSONAL_PROFILE_TYPES } from "@/lib/profile-kind";

const API = "https://verification.didit.me";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}
function apiKey() {
  const k = process.env["DIDIT_API_KEY"]?.trim();
  if (!k) throw new Error("Company checks aren't set up yet.");
  return k;
}
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function access(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  if (a.role === "investor") throw new Error("Only Harmonious or this fund's managers can open the company check.");
  return a;
}

async function company(d: any, profileId: string | null) {
  if (!profileId) return null;
  const { data: profile, error } = await d.from("investment_profiles")
    .select("id, profile_type, legal_name, display_label, details, address_line1, address_line2, city, region, postal_code, country, tax_id_type, tax_id_last4, person_id, trust_registered").eq("id", profileId).maybeSingle();
  if (error) throw new Error("The investor's company details could not be loaded.");
  if (!profile || PERSONAL_PROFILE_TYPES.has(String(profile.profile_type))) return null;
  const { data: ev } = await d.from("entity_verifications").select("*").eq("profile_id", profile.id).maybeSingle();
  return { profile, ev: ev ?? null };
}

function toldDetails(profile: any, ev: any): ToldDetails & { country: string | null; registrationNumber: string | null } {
  const address = [ev?.address_line1 ?? profile.address_line1, ev?.city ?? profile.city, ev?.region ?? profile.region, ev?.postal_code ?? profile.postal_code].map(text).filter(Boolean).join(", ");
  return {
    legalName: text(ev?.legal_name) ?? text(profile.legal_name), entityType: text(ev?.entity_type) ?? text(profile.profile_type),
    jurisdiction: text(ev?.formation_jurisdiction) ?? text(profile.details?.jurisdiction), formed: text(ev?.formation_date),
    address: address || null, taxLast4: text(ev?.tax_id_last4) ?? (profile.tax_id_type === "ein" ? text(profile.tax_id_last4) : null),
    country: text(ev?.country) ?? text(profile.country), registrationNumber: text(profile.details?.registration_number) ?? text(profile.details?.registrationNumber),
  };
}

/** Whether a registry lookup or full company check applies: never for a trust under an SSN or a trust that is not registered. */
const eligibility = (profile: any) => lookupEligibility({ profileType: profile.profile_type, taxIdType: profile.tax_id_type, trustRegistered: profile.trust_registered });
const skipsCompanyCheck = (profile: any) => !eligibility(profile).run;
const skipReason = (profile: any) => eligibility(profile).reason ?? "No company check is needed for this investor.";

async function call(method: "GET" | "POST", path: string, body?: unknown, opts: { timeoutMs?: number; idempotencyKey?: string } = {}) {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { "x-api-key": apiKey(), accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
    });
  } catch (e) {
    console.error("[company-check] request failed", path.split("/").slice(0, 4).join("/"), e instanceof Error ? e.name : "error");
    return { status: 0, json: null as any };
  }
  let json: any = null;
  try { json = await res.json(); } catch { json = null; }
  if (!res.ok) console.error("[company-check] request refused", path.split("/").slice(0, 4).join("/"), res.status, text(json?.code) ?? "");
  return { status: res.status, json };
}

function view(row: any) {
  const summary = (row.summary ?? null) as CheckSummary | null;
  return {
    id: String(row.id), method: row.method as CheckMethod, methodLabel: METHOD_LABEL[row.method as CheckMethod] ?? "Company check",
    status: row.status as CheckStatus, statusLabel: STATUS_LABEL[row.status as CheckStatus] ?? String(row.status),
    createdAt: String(row.created_at), updatedAt: String(row.updated_at), sentTo: text(row.sent_to), lastSentAt: text(row.last_sent_at), note: text(row.note),
    summary: hasResultData(summary) ? summary : null,
    candidates: row.status === "candidates" ? ((row.candidates ?? []) as RegistryCandidate[]) : [],
  };
}

async function listedPeople(d: any, profileId: string) {
  const { data: rels } = await d.from("investment_profile_relationships")
    .select("role, ownership_percent, is_authorized_signer, status, persons:person_id(id, user_id, legal_first_name, legal_last_name, preferred_name, email, kyc_status, merged_into_person_id)")
    .eq("profile_id", profileId).neq("status", "removed");
  const rows = ((rels ?? []) as any[]).filter((r) => r.persons && !r.persons.merged_into_person_id);
  const personIds = [...new Set(rows.map((r) => String(r.persons.id)))];
  // Same lookup as the investor record: the person record or the person's own login.
  const { loginChecksByPerson } = await import("@/lib/distribution-identity.server");
  const byPerson = await loginChecksByPerson(personIds);
  const newest = new Map<string, string>();
  for (const [pid, list] of byPerson) {
    const decided = list.find((c) => !["", "not_started", "pending", "in_progress", "started"].includes(String(c.status ?? "")));
    if (decided) newest.set(pid, String(decided.status));
  }
  return rows.map((r) => {
    const login = newest.get(String(r.persons.id));
    const status = login === "approved" ? "approved" : String(r.persons.kyc_status ?? "not_started");
    return {
      name: [r.persons.legal_first_name, r.persons.legal_last_name].filter(Boolean).join(" ") || r.persons.preferred_name || r.persons.email || "Unnamed person",
      role: String(r.role ?? "").replace(/_/g, " "), signer: r.is_authorized_signer === true,
      ownershipPercent: r.ownership_percent === null || r.ownership_percent === undefined ? null : Number(r.ownership_percent),
      identity: status.replace(/_/g, " "), email: text(r.persons.email),
    };
  });
}

async function contacts(d: any, row: any, profileId: string) {
  const out = new Map<string, string>();
  const add = (email: unknown, name: string) => { const e = text(email)?.toLowerCase(); if (e && !out.has(e)) out.set(e, name); };
  if (row.person_id) {
    const { data: p } = await d.from("persons").select("email, legal_first_name, legal_last_name").eq("id", row.person_id).maybeSingle();
    add(p?.email, [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || "Investor contact");
  }
  for (const p of await listedPeople(d, profileId)) add(p.email, p.name);
  return [...out.entries()].map(([email, name]) => ({ email, name }));
}

async function workflowFor(d: any, offeringId: string) {
  const { data } = await d.from("offerings").select("name, didit_kyb_workflow_id").eq("id", offeringId).maybeSingle();
  return { fundName: text(data?.name), workflowId: text(data?.didit_kyb_workflow_id) ?? text(process.env["DIDIT_KYB_WORKFLOW_ID"]) };
}

/** Finished company checks that arrived with no investor attached. Staff only. */
async function unattachedChecks(d: any, legalName: string | null) {
  const { data: events } = await d.from("didit_webhook_events")
    .select("session_id, status, received_at, kind:payload->>session_kind, company:payload->decision->registry_checks->0->company->>company_name, hasRegistry:payload->decision->registry_checks->0->>status")
    .eq("payload->>session_kind", "business").in("status", ["Approved", "Declined", "In Review"]).not("session_id", "is", null)
    .order("received_at", { ascending: false }).limit(200);
  const newest = new Map<string, any>();
  for (const e of (events ?? []) as any[]) if (!newest.has(String(e.session_id))) newest.set(String(e.session_id), e);
  if (!newest.size) return [];
  const { data: taken } = await d.from("entity_check_results").select("provider_ref").in("provider_ref", [...newest.keys()]);
  const used = new Set(((taken ?? []) as any[]).map((r) => String(r.provider_ref)));
  const mine = normalizeCompanyName(legalName);
  return [...newest.values()].filter((e) => !used.has(String(e.session_id))).map((e) => ({
    sessionId: String(e.session_id), status: String(e.status), receivedAt: String(e.received_at), companyName: text(e.company),
    hasFullResult: !!e.hasRegistry, sameName: !!mine && normalizeCompanyName(text(e.company)) === mine,
  })).sort((a, b) => Number(b.sameName) - Number(a.sameName));
}

export async function companyCheckCard(userId: string, onboardingId: string, includeUnattached = false) {
  const a = await access(userId, onboardingId);
  const d = await db();
  const ent = await company(d, a.row.investment_profile_id);
  // A trust on a person's own Social Security number follows the individual path: no check card.
  if (!ent || (String(ent.profile.profile_type) === "trust" && ent.profile.tax_id_type === "ssn")) return { isCompany: false as const, isTrust: false as const };
  const told = toldDetails(ent.profile, ent.ev);
  const { data: rows, error } = await d.from("entity_check_results").select("*").eq("profile_id", ent.profile.id).order("created_at", { ascending: false }).limit(40);
  if (error) throw new Error("The company check history could not be loaded.");
  const results = ((rows ?? []) as any[]).map(view);
  const latest = latestWithRegistry(results);
  const openLink = results.find((r) => r.method === "link" && ["sending", "sent", "in_progress"].includes(r.status)) ?? null;
  const country = registryCountryCode(told.country, told.jurisdiction);
  const { workflowId } = await workflowFor(d, a.row.offering_id);
  const staff = a.role === "staff";
  const elig = eligibility(ent.profile);
  const people = await listedPeople(d, ent.profile.id);
  const registry = latest?.summary?.registry ?? null;
  const flags = registryFlags(told, registry);
  const isTrust = String(ent.profile.profile_type) === "trust";
  const companyDocuments = await companyDocumentCount(d, ent);
  const auto = autoApproval(autoFacts(ent, told, flags, companyDocuments));
  const { entityDecider } = await import("@/lib/prior-verification.server");
  const canDecide = ent.ev?.kyb_status === "review" && (await entityDecider(d, userId, a.role, a.row, ent.profile.id)).allowed;
  return {
    waitingOn: auto.waitingOn, canDecide,
    approvedAutomatically: ent.ev?.kyb_status === "approved" && !ent.ev?.reviewer_id && String(ent.ev?.review_notes ?? "").startsWith("Approved automatically"),
    isCompany: true as const,
    isTrust,
    notNeeded: !elig.run, notNeededReason: elig.reason,
    trustPath: isTrust ? TRUST_PATH_LABEL[trustPath(ent.profile.tax_id_type, ent.profile.trust_registered)] : null,
    flags,
    checklist: companyChecklist({
      registry, flags, lookupApplies: elig.run, lookupReason: elig.reason,
      taxOnFile: Boolean(text(ent.profile.tax_id_last4) ?? text(ent.ev?.tax_id_last4)), people,
      noOwnersOver25: ent.profile.details?.kyc?.no_owners_over_25 === true, ownersApply: ownersApply(ent.profile.profile_type),
      screeningStatus: String(ent.ev?.entity_aml_status ?? "not_started"), documentsOnFile: companyDocuments + (latest?.summary?.documents.length ?? 0),
      businessStatus: String(ent.ev?.kyb_status ?? "not_started"), waitingOn: auto.waitingOn,
    }),
    companyName: told.legalName ?? text(ent.profile.display_label) ?? "This company",
    businessStatus: String(ent.ev?.kyb_status ?? "not_started"), screeningStatus: String(ent.ev?.entity_aml_status ?? "not_started"),
    told, results, latestId: latest?.id ?? null, compare: compareTold(told, latest?.summary?.registry ?? null),
    listedPeople: people, contacts: await contacts(d, a.row, ent.profile.id),
    lookupProblem: !told.legalName ? "Add the company's legal name under Details first." : !country ? "The registry lookup needs the state the company was formed in. You can still run the company check with the name and tax number." : null,
    linkProblem: workflowId ? null : "The full company check is not set up for this fund yet. Ask Harmonious to turn it on.",
    openLink: openLink ? { id: openLink.id, statusLabel: openLink.statusLabel, sentTo: openLink.sentTo, resend: resendDecision({ status: openLink.status, lastSentAt: openLink.lastSentAt }, Date.now()) } : null,
    staff, unattached: staff && includeUnattached ? await unattachedChecks(d, told.legalName) : [],
  };
}

/** Company papers on file: profile Documents (rejected ones dropped) plus the business page's uploads. Tax forms and proof of accreditation never count. */
async function companyDocumentCount(d: any, ent: { profile: any; ev: any }) {
  const { data: docs } = await d.from("investor_documents").select("doc_kind, review_status").eq("investment_profile_id", ent.profile.id).limit(200);
  const { businessDocumentEvidence } = await import("@/lib/business-documents");
  return businessDocumentEvidence((docs ?? []) as any[], (ent.ev?.formation_documents ?? []) as any[], String(ent.profile.profile_type)).length;
}

function autoFacts(ent: { profile: any; ev: any }, told: ToldDetails, flags: ReturnType<typeof registryFlags>, companyDocuments: number) {
  return {
    profileType: text(ent.profile.profile_type), businessStatus: String(ent.ev?.kyb_status ?? "not_started"), screeningStatus: String(ent.ev?.entity_aml_status ?? "not_started"),
    hasName: !!told.legalName, taxOnFile: Boolean(text(ent.profile.tax_id_last4) ?? text(ent.ev?.tax_id_last4)), companyDocuments, flags,
    // A reviewer's name on a check that is open again means a person already sent it back once.
    sentBackByReviewer: !!ent.ev?.reviewer_id && ent.ev?.kyb_status !== "approved",
  };
}

/**
 * Approve a company check by itself when the rule allows it. Called after anything that adds evidence
 * (submission, screening, registry record, finished full check). Never throws and never approves on a page view.
 */
export async function autoApproveCompanyIfReady(profileId: string | null | undefined, ctx: { actor: string | null; trigger: string }): Promise<{ approved: boolean; waitingOn: string[] }> {
  try {
    if (!profileId) return { approved: false, waitingOn: [] };
    const d = await db();
    const ent = await company(d, profileId);
    if (!ent?.ev) return { approved: false, waitingOn: [] };
    const told = toldDetails(ent.profile, ent.ev);
    const { data: rows } = await d.from("entity_check_results").select("*").eq("profile_id", ent.profile.id).order("created_at", { ascending: false }).limit(40);
    const latest = latestWithRegistry(((rows ?? []) as any[]).map(view));
    const flags = registryFlags(told, latest?.summary?.registry ?? null);
    const companyDocuments = await companyDocumentCount(d, ent);
    const decision = autoApproval(autoFacts(ent, told, flags, companyDocuments));
    if (!decision.approve) return { approved: false, waitingOn: decision.waitingOn };
    const now = new Date().toISOString();
    const { data: saved, error } = await d.from("entity_verifications")
      .update({ kyb_status: "approved", verified_at: now, review_notes: AUTO_APPROVAL_NOTE, updated_at: now })
      .eq("id", ent.ev.id).eq("updated_at", ent.ev.updated_at).eq("kyb_status", "review").eq("entity_aml_status", "approved").is("reviewer_id", null).select("id");
    if (error || !(saved ?? []).length) return { approved: false, waitingOn: ["The check changed while it was being approved. Press Run company check again."] };
    await d.from("investment_profile_events").insert({
      profile_id: ent.profile.id, actor_id: ctx.actor, event: "entity_verification_auto_approved",
      detail: { trigger: ctx.trigger, company_documents: companyDocuments, registry_on_file: !!latest?.summary?.registry, registry_notes: flags.map((f) => f.key), rule: "document_tax_number_clean_screening" },
    });
    const { data: obs } = await d.from("investor_onboardings").select("id, offering_id").eq("investment_profile_id", ent.profile.id).is("removed_at", null).not("stage", "in", "(declined,cancelled)");
    const list = (obs ?? []) as any[];
    if (list[0]) await logEvent(d, list[0], "company_check_auto_approved", ctx.actor, { trigger: ctx.trigger });
    const { reconcileAfter } = await import("@/lib/investor-onboarding.server");
    await reconcileAfter(list.map((o) => String(o.id)), { actorUserId: ctx.actor, trigger: "entity_verification_auto_approved" });
    return { approved: true, waitingOn: [] };
  } catch (e) {
    console.error("[company-check] automatic approval skipped", e instanceof Error ? e.message : "error");
    return { approved: false, waitingOn: [] };
  }
}

/** The one button on the card: screen and submit the company from what is on file (name and tax number are enough), then approve it when the rule allows. */
export async function runCompanyCheck(userId: string, onboardingId: string) {
  const a = await access(userId, onboardingId);
  const d = await db();
  const ent = await company(d, a.row.investment_profile_id);
  if (!ent) throw new Error("This investment is not through a company, fund or trust.");
  const told = toldDetails(ent.profile, ent.ev);
  if (!told.legalName) throw new Error("Add the company's legal name under Details first.");
  if (!text(ent.profile.tax_id_last4) && !text(ent.ev?.tax_id_last4)) throw new Error("Add the company's tax number (EIN) under Details first.");
  const business = String(ent.ev?.kyb_status ?? "not_started");
  const screening = String(ent.ev?.entity_aml_status ?? "not_started");
  if (business === "approved") return { approved: true, alreadyApproved: true, waitingOn: [] as string[] };
  let result: { approved: boolean; waitingOn: string[] };
  if (business === "review" && ["approved", "review", "declined"].includes(screening)) {
    result = await autoApproveCompanyIfReady(ent.profile.id, { actor: userId, trigger: "company_check_run" });
  } else {
    const r = await (await import("@/lib/prior-verification.server")).runAutomaticEntityVerification(userId, onboardingId);
    result = { approved: r.autoApproved === true, waitingOn: r.waitingOn ?? [] };
  }
  await logEvent(d, a.row, "company_check_run", userId, { approved: result.approved });
  return { approved: result.approved, alreadyApproved: false, waitingOn: result.waitingOn };
}

async function logEvent(d: any, row: any, event: string, actor: string | null, detail: Record<string, unknown>) {
  await d.from("investor_onboarding_events").insert({ onboarding_id: row.id, offering_id: row.offering_id, event, actor_user_id: actor, detail });
}

/** What a reviewer has to confirm on a record that was pulled in, kept with the result. */
function flagNote(told: ToldDetails | undefined, summary: CheckSummary): string | null {
  if (!told) return null;
  const flags = registryFlags(told, summary.registry).filter((f) => f.needsReviewer);
  return flags.length ? `Needs a reviewer: ${flags.map((f) => f.label).join(" ")}`.slice(0, 600) : null;
}

async function retrieve(d: any, resultId: string, candidateId: string, profileId: string, told?: ToldDetails) {
  const sel = await call("POST", "/v3/kyb/select/", { kyb_response_id: candidateId, vendor_data: profileId, metadata: { company_check: resultId } }, { timeoutMs: 60_000, idempotencyKey: `company-lookup-${resultId}` });
  if (sel.status !== 200 || !sel.json) {
    const stale = sel.status === 400 || sel.status === 404;
    await d.from("entity_check_results").update({ status: "failed", candidates: null, note: stale ? "That search result is no longer available. Run the lookup again." : "The registry could not be reached. Try again later.", updated_at: new Date().toISOString() }).eq("id", resultId);
    return "failed" as const;
  }
  const summary = projectCompanyCheck(sel.json);
  const status: CheckStatus = summary.registry?.resolved === false ? "pending" : "resolved";
  await d.from("entity_check_results").update({ status, provider_ref: text(sel.json.request_id), summary, candidates: null, note: flagNote(told, summary), updated_at: new Date().toISOString() }).eq("id", resultId);
  return status;
}

/** Search the registry from details on file; retrieve the record when exactly one company fits, else let a reviewer pick. */
async function lookup(d: any, input: { profile: any; ev: any; onboardingId: string | null; offeringId: string | null; actor: string | null; resultId?: string | null }) {
  const told = toldDetails(input.profile, input.ev);
  const country = registryCountryCode(told.country, told.jurisdiction);
  if (!told.legalName) throw new Error("Add the company's legal name under Details first.");
  if (!country) throw new Error("Add where the company was formed under Details first. A US company needs its state.");
  const now = new Date().toISOString();
  let resultId = input.resultId ?? null;
  if (!resultId) {
    const { data: created, error } = await d.from("entity_check_results").insert({ profile_id: input.profile.id, onboarding_id: input.onboardingId, offering_id: input.offeringId, method: "lookup", status: "pending", started_by: input.actor }).select("id").single();
    if (error) throw new Error("The lookup could not be started. Please try again.");
    resultId = String(created.id);
  }
  const save = (patch: Record<string, unknown>) => d.from("entity_check_results").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", resultId);
  const search = await call("POST", "/v3/kyb/search/", { country_code: country, name: told.legalName, ...(told.registrationNumber ? { registration_number: told.registrationNumber } : {}), vendor_data: input.profile.id }, { timeoutMs: 60_000 });
  if (search.status === 400 && search.json?.code === "kyb_registry_country_unsupported") { await save({ status: "no_match", note: "No company registry is available for where this company was formed." }); return { resultId, status: "no_match" as CheckStatus }; }
  if (search.status !== 200) { await save({ status: "failed", note: search.status === 403 ? "The lookup could not run. Harmonious needs to check the verification account." : "The registry could not be reached. Try again later." }); return { resultId, status: "failed" as CheckStatus }; }
  const candidates = candidatesFromSearch(search.json);
  if (!candidates.length) { await save({ status: "no_match", note: `No registry record was found for "${told.legalName}".` }); return { resultId, status: "no_match" as CheckStatus }; }
  const picked = pickCandidate(candidates, { name: told.legalName, registrationNumber: told.registrationNumber, state: usStateCode(told.jurisdiction) });
  if (!picked) { await save({ status: "candidates", candidates: candidates.slice(0, 15), note: null }); return { resultId, status: "candidates" as CheckStatus, searchedAt: now }; }
  return { resultId, status: await retrieve(d, resultId, picked.id, input.profile.id, told) as CheckStatus };
}

export async function runCompanyLookup(userId: string, input: { onboardingId: string; resultId?: string | null; candidateId?: string | null }) {
  const a = await access(userId, input.onboardingId);
  const d = await db();
  const ent = await company(d, a.row.investment_profile_id);
  if (!ent) throw new Error("This investment is not through a company, fund or trust.");
  if (skipsCompanyCheck(ent.profile)) throw new Error(skipReason(ent.profile));
  let status: CheckStatus;
  if (input.resultId && input.candidateId) {
    const { data: row } = await d.from("entity_check_results").select("id, status, candidates, profile_id").eq("id", input.resultId).eq("profile_id", ent.profile.id).maybeSingle();
    const allowed = ((row?.candidates ?? []) as RegistryCandidate[]).some((c) => c.id === input.candidateId);
    if (!row || row.status !== "candidates" || !allowed) throw new Error("That choice is no longer available. Run the lookup again.");
    status = await retrieve(d, String(row.id), input.candidateId, ent.profile.id, toldDetails(ent.profile, ent.ev));
  } else {
    status = (await lookup(d, { profile: ent.profile, ev: ent.ev, onboardingId: a.row.id, offeringId: a.row.offering_id, actor: userId })).status;
  }
  await logEvent(d, a.row, "company_lookup_run", userId, { status, picked: !!input.candidateId });
  const auto = await autoApproveCompanyIfReady(ent.profile.id, { actor: userId, trigger: "company_lookup_run" });
  return { status, statusLabel: STATUS_LABEL[status], autoApproved: auto.approved };
}

/** Part of "Run automatic business check": look the company up once, unless a lookup is already on file. Never blocks the screening. */
export async function lookupIfNone(userId: string, onboardingId: string) {
  try {
    const a = await access(userId, onboardingId);
    const d = await db();
    const { data: existing } = await d.from("entity_check_results").select("id").eq("profile_id", a.row.investment_profile_id).eq("method", "lookup").in("status", ["queued", "pending", "candidates", "resolved"]).limit(1);
    if ((existing ?? []).length) return { ran: false };
    return { ran: true, ...(await runCompanyLookup(userId, { onboardingId })) };
  } catch (e) { console.error("[company-check] lookup skipped", e instanceof Error ? e.message : "error"); return { ran: false }; }
}

/** Called when a company's details are submitted for review: the lookup runs once on the next scheduled pass. */
export async function queueCompanyLookup(profileId: string, actorUserId: string | null) {
  try {
    const d = await db();
    const { data: open } = await d.from("entity_check_results").select("id").eq("profile_id", profileId).eq("method", "lookup").in("status", ["queued", "pending", "candidates", "resolved"]).limit(1);
    if ((open ?? []).length) return { queued: false };
    const ent = await company(d, profileId);
    if (!ent || skipsCompanyCheck(ent.profile)) return { queued: false };
    const { data: ob } = await d.from("investor_onboardings").select("id, offering_id").eq("investment_profile_id", profileId).is("removed_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const { error } = await d.from("entity_check_results").insert({ profile_id: profileId, onboarding_id: ob?.id ?? null, offering_id: ob?.offering_id ?? null, method: "lookup", status: "queued", started_by: actorUserId });
    return { queued: !error };
  } catch (e) { console.error("[company-check] queue failed", e instanceof Error ? e.message : "error"); return { queued: false }; }
}

/** Scheduled pass: a few waiting lookups per run, each tried once. */
export async function runQueuedCompanyLookups(limit = 3) {
  const d = await db();
  const { data: rows } = await d.from("entity_check_results").select("id, profile_id, onboarding_id, offering_id, started_by").eq("status", "queued").order("created_at", { ascending: true }).limit(limit);
  let ran = 0, skipped = 0;
  for (const row of (rows ?? []) as any[]) {
    // Claim the row first so two passes never look the same company up twice.
    const { data: claimed } = await d.from("entity_check_results").update({ status: "pending", updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "queued").select("id");
    if (!(claimed ?? []).length) continue;
    try {
      const ent = await company(d, row.profile_id);
      if (!ent || skipsCompanyCheck(ent.profile)) { await d.from("entity_check_results").update({ status: "failed", note: "No company check is needed for this investor." }).eq("id", row.id); skipped++; continue; }
      await lookup(d, { profile: ent.profile, ev: ent.ev, onboardingId: row.onboarding_id, offeringId: row.offering_id, actor: row.started_by, resultId: String(row.id) });
      await autoApproveCompanyIfReady(row.profile_id, { actor: row.started_by, trigger: "company_lookup_scheduled" });
      ran++;
    } catch (e) {
      await d.from("entity_check_results").update({ status: "failed", note: e instanceof Error ? e.message.slice(0, 300) : "The lookup could not run.", updated_at: new Date().toISOString() }).eq("id", row.id);
      skipped++;
    }
  }
  return { ran, skipped };
}

async function emailLink(to: string, input: { resultId: string; url: string; companyName: string; fundName: string | null; contactName: string | null; day: string }) {
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const result = await sendTemplateEmail("manager-alert", to, {
    idempotencyKey: `company-check-${input.resultId}-${input.day}`,
    templateData: {
      managerName: input.contactName ?? "there",
      headline: "Please confirm your company's details",
      intro: `Harmonious needs to confirm ${input.companyName} before its investment${input.fundName ? ` in ${input.fundName}` : ""} can go ahead.\nUse the secure link below to confirm the company's registration details, its owners and its documents. It usually takes about ten minutes, and you can stop and come back to it.`,
      details: [{ label: "Company", value: input.companyName }, ...(input.fundName ? [{ label: "Fund", value: input.fundName }] : [])],
      portalUrl: input.url, personal: true,
    },
  });
  return (result as any)?.sent !== false;
}

/** Email the company's contact one link for the full check. An open link is re-sent at most once a day; an expired one is replaced. */
export async function sendFullCompanyCheck(userId: string, input: { onboardingId: string; email: string }) {
  const a = await access(userId, input.onboardingId);
  const d = await db();
  const ent = await company(d, a.row.investment_profile_id);
  if (!ent) throw new Error("This investment is not through a company, fund or trust.");
  if (skipsCompanyCheck(ent.profile)) throw new Error(skipReason(ent.profile));
  const allowed = await contacts(d, a.row, ent.profile.id);
  const to = allowed.find((c) => c.email === input.email.trim().toLowerCase());
  if (!to) throw new Error("Choose one of the people already listed on this investment.");
  const told = toldDetails(ent.profile, ent.ev);
  const companyName = told.legalName ?? "your company";
  const { fundName, workflowId } = await workflowFor(d, a.row.offering_id);
  if (!workflowId) throw new Error("The full company check is not set up for this fund yet. Ask Harmonious to turn it on.");
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const { data: openRows } = await d.from("entity_check_results").select("id, status, last_sent_at, link_url, sent_to").eq("profile_id", ent.profile.id).eq("method", "link").in("status", ["sent", "in_progress"]).order("created_at", { ascending: false }).limit(1);
  const open = ((openRows ?? []) as any[])[0] ?? null;
  const decision = resendDecision(open ? { status: open.status, lastSentAt: open.last_sent_at } : null, now.getTime());
  if (decision.action === "wait") throw new Error(decision.reason ?? "This link was sent recently.");
  if (decision.action === "resend" && open?.link_url) {
    const emailed = await emailLink(to.email, { resultId: String(open.id), url: String(open.link_url), companyName, fundName, contactName: to.name, day });
    if (!emailed) throw new Error("That email address can't receive this message. Choose another contact.");
    await d.from("entity_check_results").update({ last_sent_at: now.toISOString(), sent_to: to.email, updated_at: now.toISOString() }).eq("id", open.id);
    await logEvent(d, a.row, "company_check_link_resent", userId, { resultId: open.id });
    return { outcome: "resent" as const, sentTo: to.email };
  }
  const { data: created, error } = await d.from("entity_check_results").insert({ profile_id: ent.profile.id, onboarding_id: a.row.id, offering_id: a.row.offering_id, method: "link", status: "sending", started_by: userId, sent_to: to.email }).select("id").single();
  if (error) throw new Error("The full company check could not be started. Please try again.");
  const resultId = String(created.id);
  const country = registryCountryCode(told.country, told.jurisdiction);
  const site = process.env["VITE_SITE_URL"] ?? "https://app.harmonious.co";
  const session = await call("POST", "/v3/session/", {
    workflow_id: workflowId, vendor_data: resultId, metadata: { company_check: resultId }, callback: `${site}/home`,
    ...(country ? { expected_details: { company_name: companyName, registry_country: country, ...(told.registrationNumber ? { registration_number: told.registrationNumber } : {}) } } : {}),
  }, { idempotencyKey: `company-check-${resultId}` });
  const url = text(session.json?.url) ?? text(session.json?.session_url) ?? text(session.json?.verification_url);
  if (session.status < 200 || session.status >= 300 || !url) {
    await d.from("entity_check_results").update({ status: "failed", note: "The full company check could not be started. Try again later.", updated_at: new Date().toISOString() }).eq("id", resultId);
    throw new Error("The full company check could not be started. Try again later.");
  }
  await d.from("entity_check_results").update({ status: "sent", provider_ref: text(session.json?.session_id), link_url: url, last_sent_at: now.toISOString(), updated_at: now.toISOString() }).eq("id", resultId);
  let emailed = false;
  try { emailed = await emailLink(to.email, { resultId, url, companyName, fundName, contactName: to.name, day }); } catch (e) { console.error("[company-check] email failed", e instanceof Error ? e.message : "error"); }
  if (!emailed) await d.from("entity_check_results").update({ note: "The link was created but the email did not go out. Press Send again.", last_sent_at: null }).eq("id", resultId);
  await logEvent(d, a.row, "company_check_link_sent", userId, { resultId, emailed });
  return { outcome: emailed ? ("sent" as const) : ("created" as const), sentTo: to.email };
}

async function storedDecision(d: any, sessionId: string): Promise<Record<string, any> | null> {
  const { data } = await d.from("didit_webhook_events").select("payload").eq("session_id", sessionId).in("webhook_type", ["status.updated", "data.updated"]).order("received_at", { ascending: false }).limit(5);
  for (const e of (data ?? []) as any[]) {
    const dec = e.payload?.["_harmonious_full_payload_verified"] === true ? e.payload?.decision : null;
    if (dec && typeof dec === "object" && hasResultData(projectCompanyCheck(dec))) return dec;
  }
  return null;
}

async function decisionFor(d: any, sessionId: string, delivered: Record<string, any> | null) {
  if (delivered && hasResultData(projectCompanyCheck(delivered))) return delivered;
  const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
  return (await fetchDiditSessionDecision(sessionId)) ?? (await storedDecision(d, sessionId)) ?? delivered;
}

/** A finished full check puts the company check in front of a reviewer. It never approves, and never reopens an approval. */
async function markForReview(d: any, row: any, status: CheckStatus) {
  if (!["finished", "declined", "in_review"].includes(status)) return;
  const { data: profile } = await d.from("investment_profiles").select("id, legal_name").eq("id", row.profile_id).maybeSingle();
  const { data: ev } = await d.from("entity_verifications").select("id, kyb_status, updated_at").eq("profile_id", row.profile_id).maybeSingle();
  const now = new Date().toISOString();
  if (!ev) await d.from("entity_verifications").insert({ profile_id: row.profile_id, legal_name: profile?.legal_name ?? null, kyb_status: "review", submitted_at: now });
  else if (!["approved", "review"].includes(String(ev.kyb_status))) await d.from("entity_verifications").update({ kyb_status: "review", submitted_at: now, updated_at: now }).eq("id", ev.id).eq("updated_at", ev.updated_at);
  else return;
  try {
    const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server");
    await reconcileReadinessForSubjects({ investmentProfileId: row.profile_id }, "company_check_finished");
    const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
    await notifyVerificationConfirmation({ check: "KYB", status: "review", ref: `${row.id}:${status}`, subjectName: text(profile?.legal_name), subjectProfileId: row.profile_id, subjectOnboardingId: row.onboarding_id ?? null, offeringId: row.offering_id ?? null, path: row.offering_id && row.onboarding_id ? `/ops/fund/${encodeURIComponent(row.offering_id)}/investor/${encodeURIComponent(row.onboarding_id)}` : null } as any);
  } catch (e) { console.error("[company-check] follow-up failed", e instanceof Error ? e.message : "error"); }
}

async function refresh(d: any, row: any, providerStatus: string | null, delivered: Record<string, any> | null) {
  const sessionId = text(row.provider_ref);
  const decision = sessionId ? await decisionFor(d, sessionId, delivered) : delivered;
  const reported = text(decision?.["status"]) ?? providerStatus;
  const summary = decision ? projectCompanyCheck(decision) : null;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  let status = row.status as CheckStatus;
  if (row.method === "lookup") {
    if (summary?.registry) { patch["summary"] = summary; if (summary.registry.resolved) status = "resolved"; }
  } else {
    if (reported) { status = nextStatus(status, linkStatus(reported)); patch["provider_status"] = reported; }
    if (hasResultData(summary)) patch["summary"] = summary;
  }
  patch["status"] = status;
  const { error } = await d.from("entity_check_results").update(patch).eq("id", row.id);
  if (error) throw new Error("company_check_write_failed");
  if (row.method === "link") await markForReview(d, row, status);
  return status;
}

/** Provider notice for a company check the platform started. Returns matched=false for checks started elsewhere. */
export async function applyCompanyCheckNotice(input: { sessionId: string | null; vendorData: string | null; status: string | null; decision: Record<string, any> | null }) {
  const d = await db();
  let row: any = null;
  if (input.sessionId) row = (await d.from("entity_check_results").select("*").eq("provider_ref", input.sessionId).maybeSingle()).data ?? null;
  if (!row && input.vendorData && UUID.test(input.vendorData)) {
    row = (await d.from("entity_check_results").select("*").eq("id", input.vendorData).eq("method", "link").maybeSingle()).data ?? null;
    if (row && input.sessionId && !row.provider_ref) { await d.from("entity_check_results").update({ provider_ref: input.sessionId }).eq("id", row.id); row.provider_ref = input.sessionId; }
    else if (row && input.sessionId && row.provider_ref !== input.sessionId) row = null;
  }
  if (!row) return { matched: false as const };
  const status = await refresh(d, row, input.status, input.decision);
  await autoApproveCompanyIfReady(row.profile_id, { actor: null, trigger: "full_company_check_finished" });
  return { matched: true as const, status };
}

/** Re-read one check from the provider (the Sync button). */
export async function syncCompanyCheck(userId: string, input: { onboardingId: string; resultId: string }) {
  const a = await access(userId, input.onboardingId);
  const d = await db();
  const { data: row } = await d.from("entity_check_results").select("*").eq("id", input.resultId).eq("profile_id", a.row.investment_profile_id).maybeSingle();
  if (!row) throw new Error("That company check is not on this investor.");
  if (!row.provider_ref) throw new Error("This check has nothing to refresh yet.");
  const status = await refresh(d, row, null, null);
  return { status, statusLabel: STATUS_LABEL[status] };
}

/** Harmonious attaches an earlier check to this investor. Evidence only: it never approves or changes the check's status. */
export async function attachCompanyCheck(userId: string, input: { onboardingId: string; sessionId: string }) {
  const a = await access(userId, input.onboardingId);
  if (a.role !== "staff") throw new Error("Only Harmonious can attach an earlier company check.");
  const d = await db();
  const ent = await company(d, a.row.investment_profile_id);
  if (!ent) throw new Error("This investment is not through a company, fund or trust.");
  const available = await unattachedChecks(d, toldDetails(ent.profile, ent.ev).legalName);
  const found = available.find((u) => u.sessionId === input.sessionId);
  if (!found) throw new Error("That check is no longer available to attach.");
  const decision = await decisionFor(d, input.sessionId, null);
  const summary = decision ? projectCompanyCheck(decision) : null;
  const { error } = await d.from("entity_check_results").insert({
    profile_id: ent.profile.id, onboarding_id: a.row.id, offering_id: a.row.offering_id, method: "attached", status: linkStatus(text(decision?.["status"]) ?? found.status),
    provider_ref: input.sessionId, provider_status: text(decision?.["status"]) ?? found.status, summary: summary ?? {}, started_by: userId,
    note: "Attached by Harmonious from an earlier check. Attaching does not approve the company check.",
  });
  if (error) throw new Error(error.code === "23505" ? "That check is already attached to an investor." : "The check could not be attached. Please try again.");
  await logEvent(d, a.row, "company_check_attached", userId, { sameName: found.sameName });
  return { attached: true, hasResult: hasResultData(summary) };
}
