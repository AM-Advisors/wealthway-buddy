/**
 * Load an investor's details from an earlier identity/business verification done
 * elsewhere, fill in what's missing, then rerun checks.
 * Authority: Harmonious staff or that exact fund's managers (assertOnboardingAccess).
 * Loaded data never approves anything by itself:
 *  - person screening (AML) is rerun with the identity provider and its result applies;
 *  - identity (KYC) needs the person's own ID + selfie, so a fresh link is emailed;
 *  - business (KYB) details go to Harmonious review, with entity screening rerun.
 */
import { assertOnboardingAccess } from "@/lib/investor-onboarding.server";
import { PERSONAL_PROFILE_TYPES } from "@/lib/profile-kind";

const DIDIT = "https://verification.didit.me/v2";
async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

const PERSON_REQUIRED: [string, string][] = [
  ["legal_first_name", "Legal first name"], ["legal_last_name", "Last name"], ["email", "Email"], ["phone", "Phone"],
  ["date_of_birth", "Date of birth"], ["citizenship_country", "Citizenship"], ["address_line1", "Street address"],
  ["city", "City"], ["region", "State / region"], ["postal_code", "Postal code"], ["country", "Country"],
];
const ENTITY_REQUIRED: [string, string][] = [
  ["legal_name", "Entity legal name"], ["entity_type", "Entity type"], ["formation_jurisdiction", "Formation jurisdiction"],
  ["formation_date", "Formation date"], ["address_line1", "Entity street address"], ["city", "Entity city"],
  ["region", "Entity state / region"], ["postal_code", "Entity postal code"], ["country", "Entity country"],
];

const COUNTRY: Record<string, string> = { "united states": "US", usa: "US", "u.s.": "US", us: "US", america: "US", canada: "CA", "united kingdom": "GB", uk: "GB", india: "IN", china: "CN", taiwan: "TW", mexico: "MX", germany: "DE", france: "FR", australia: "AU", japan: "JP", singapore: "SG", "hong kong": "HK", israel: "IL", brazil: "BR" };
export function iso2(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return COUNTRY[s.toLowerCase()] ?? null;
}
export function amlFromResponse(a: any): "approved" | "review" | "declined" | "pending" {
  const aml = a?.aml ?? a ?? {};
  const st = String(aml.status ?? "").toLowerCase();
  if (st === "declined") return "declined";
  if (st === "in review") return "review";
  return st === "approved" ? "approved" : "pending";
}

async function access(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  if (a.role === "investor") throw new Error("Only Harmonious or this fund's managers can do this.");
  return a;
}
async function entityProfile(d: any, profileId: string | null) {
  if (!profileId) return null;
  const { data: p } = await d.from("investment_profiles").select("id, profile_type, legal_name, details, address_line1, address_line2, city, region, postal_code, country").eq("id", profileId).maybeSingle();
  if (!p || PERSONAL_PROFILE_TYPES.has(String(p.profile_type))) return null;
  const { data: ev } = await d.from("entity_verifications").select("*").eq("profile_id", p.id).maybeSingle();
  return { profile: p, ev };
}

export function automaticEntityPatch(current: { kyb_status?: string | null } | null, screening: ReturnType<typeof amlFromResponse>, at: string) {
  return {
    entity_aml_status: screening,
    screened_at: at,
    ...(current?.kyb_status === "approved" ? {} : { kyb_status: "review" as const, submitted_at: at }),
    updated_at: at,
  };
}

export async function missingInfo(userId: string, onboardingId: string) {
  const a = await access(userId, onboardingId);
  const { row } = a;
  const d = await db();
  const { data: p } = row.person_id ? await d.from("persons").select("*").eq("id", row.person_id).maybeSingle() : { data: null };
  const ent = await entityProfile(d, row.investment_profile_id);
  const evOrProfile = { ...(ent?.ev ?? {}), legal_name: ent?.ev?.legal_name ?? ent?.profile?.legal_name };
  // Same identity rule as the investor's own Verification step: an approved login check counts.
  const { personIdentityCheck } = await import("@/lib/person-identity.server");
  const { personKycFromLoginCheck } = await import("@/lib/person-identity-model");
  const login = row.person_id ? await personIdentityCheck(p?.user_id ?? row.investor_user_id ?? null, row.person_id) : null;
  return {
    person: PERSON_REQUIRED.filter(([k]) => blank(p?.[k])).map(([, l]) => l),
    entity: ent ? ENTITY_REQUIRED.filter(([k]) => blank((evOrProfile as any)[k])).map(([, l]) => l) : null,
    kyc: personKycFromLoginCheck(p?.kyc_status ?? null, login?.status ?? null), aml: p?.aml_status ?? "not_started",
    kyb: ent ? (ent.ev?.kyb_status ?? "not_started") : null, entityAml: ent ? (ent.ev?.entity_aml_status ?? "not_started") : null,
    hasEmail: !blank(p?.email),
    canDecideEntity: !!ent && ent.ev?.kyb_status === "review" && (await entityDecider(d, userId, a.role, row, ent.profile.id)).allowed,
  };
}

async function isVerificationDecider(d: any, userId: string) {
  const { data } = await d.from("user_roles").select("role").eq("user_id", userId);
  const { ACCOUNT_KYC_DECIDERS } = await import("@/lib/account-kyc-model");
  return ((data ?? []) as any[]).some((r) => ACCOUNT_KYC_DECIDERS.includes(String(r.role)));
}

/**
 * Who decides a business or trust check: a Harmonious reviewer, or the fund's own manager when this
 * investing party's only open investments are in that fund. access() already excludes the investor.
 */
export async function entityDecider(d: any, userId: string, role: string, row: any, profileId: string): Promise<{ allowed: boolean; asManager: boolean; reason?: string }> {
  if (await isVerificationDecider(d, userId)) return { allowed: true, asManager: false };
  if (role !== "manager") return { allowed: false, asManager: false, reason: "Only Harmonious Operations and compliance, or this fund's manager, can decide business checks." };
  const { data: others } = await d.from("investor_onboardings").select("id").eq("investment_profile_id", profileId).neq("offering_id", row.offering_id).is("removed_at", null).not("stage", "in", "(declined,cancelled)").limit(1);
  if ((others ?? []).length) return { allowed: false, asManager: true, reason: "This investor also invests in another fund, so Harmonious decides this check." };
  return { allowed: true, asManager: true };
}

/** Why a sync cannot run without a person, and what to do next. */
export function noPersonMessage(hasAccount: boolean) {
  return hasAccount
    ? "This investor's account has more than one record, so it could not be connected automatically. Ask Harmonious to choose the right one."
    : "This investor has no details yet. Add their legal name and email under Details, save, then sync again.";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pull a completed identity-provider session onto this investment's person (manual records included).
 * Uses the session already linked to the investment, or a session id entered by staff/managers,
 * which must match the person's date of birth or email before it is linked. Results apply only
 * through the normal provider auto-apply (approved sessions; ruled-out matches don't hold review).
 */
export async function syncProviderSession(userId: string, onboardingId: string, sessionRef?: string | null) {
  const { row } = await access(userId, onboardingId);
  const d = await db();
  const { data: ob } = await d.from("investor_onboardings").select("id, offering_id, person_id, investor_user_id, questionnaire_didit_session_id").eq("id", row.id).maybeSingle();
  if (!ob) throw new Error("That investment was not found.");
  // A signed-in investor's own record connects by itself; staff never retype what the account already holds.
  if (!ob.person_id && ob.investor_user_id) {
    const { linkPersonIfMissing } = await import("@/lib/investor-onboarding.server");
    await linkPersonIfMissing(ob);
  }
  if (!ob.person_id) throw new Error(noPersonMessage(Boolean(ob.investor_user_id)));
  const ref = sessionRef?.trim() || null;
  let sessionId: string | null = ob.questionnaire_didit_session_id ?? null;
  // Same rule as the investor's own Verification step: the account's approved check is this person's check.
  if (!sessionId && !ref && ob.investor_user_id) {
    const { data: acct } = await d.from("account_identity_checks").select("session_id").eq("user_id", ob.investor_user_id).eq("status", "approved").not("session_id", "is", null).order("updated_at", { ascending: false }).limit(1);
    const found = ((acct ?? []) as any[])[0]?.session_id ?? null;
    if (found) {
      await d.from("investor_onboardings").update({ questionnaire_didit_session_id: found }).eq("id", ob.id).is("questionnaire_didit_session_id", null);
      sessionId = String(found);
    }
  }
  if (ref && UUID.test(ref) && ref !== sessionId) {
    const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
    const dec: any = await fetchDiditSessionDecision(ref);
    if (!dec) throw new Error("That verification session couldn't be found.");
    const { data: p } = await d.from("persons").select("date_of_birth, email").eq("id", ob.person_id).maybeSingle();
    const id = (Array.isArray(dec.id_verifications) ? dec.id_verifications[0] : dec.id_verification) ?? {};
    const dob = String(id.date_of_birth ?? "").slice(0, 10);
    const emails = JSON.stringify(dec).toLowerCase();
    const dobOk = !!dob && !!p?.date_of_birth && String(p.date_of_birth).slice(0, 10) === dob;
    const emailOk = !!p?.email && emails.includes(String(p.email).toLowerCase());
    if (!dobOk && !emailOk) throw new Error("That session doesn't match this investor's date of birth or email, so it wasn't linked.");
    await d.from("investor_onboardings").update({ questionnaire_didit_session_id: ref }).eq("id", ob.id);
    sessionId = ref;
  }
  if (!sessionId) throw new Error("No verification session is linked. Paste the session ID from the verification provider in Reference.");
  const { autoApplyDiditForOnboarding } = await import("@/lib/didit-auto-apply.server");
  const r: any = await autoApplyDiditForOnboarding(ob.id, userId);
  const { data: after } = await d.from("persons").select("kyc_status, aml_status").eq("id", ob.person_id).maybeSingle();
  return { applied: !!r.applied, reason: r.reason ?? null, changed: r.changed ?? 0, kyc: after?.kyc_status ?? null, aml: after?.aml_status ?? null, sessionId };
}

export type PriorInput = {
  onboardingId: string; provider: string; checkedOn: string; reference?: string | null;
  person?: Record<string, string>; entity?: Record<string, string>;
  rerun: { aml: boolean; kycLink: boolean; kyb: boolean };
};

async function screen(body: Record<string, unknown>) {
  const key = process.env["DIDIT_API_KEY"]?.trim();
  if (!key) throw new Error("Screening isn't configured yet.");
  const res = await fetch(`${DIDIT}/aml/`, { method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) { console.error("[prior-verification] screening failed", res.status, text.slice(0, 300)); throw new Error(`Screening couldn't run [${res.status}].`); }
  return amlFromResponse(JSON.parse(text));
}

/** Name screening for a business or trust; returns a screening status only, never a business approval. */
export async function screenEntityName(name: string, countryOrJurisdiction: string | null) {
  const nationality = iso2(countryOrJurisdiction);
  return screen({ full_name: name, entity_type: "company", ...(nationality ? { nationality } : {}) });
}

/** Start a fresh business screening from canonical saved details; business approval remains human. */
export async function runAutomaticEntityVerification(userId: string, onboardingId: string) {
  const { row } = await access(userId, onboardingId);
  const d = await db();
  const ent = await entityProfile(d, row.investment_profile_id);
  if (!ent) throw new Error("This investment is not through a business or trust.");
  if (ent.ev?.kyb_status === "approved" && ent.ev?.entity_aml_status === "approved") {
    return { alreadyComplete: true, kyb: "approved", entityAml: "approved", registryLookup: null, autoApproved: false, waitingOn: [] as string[] };
  }
  const name = String(ent.ev?.legal_name ?? ent.profile.legal_name ?? "").trim();
  if (name.length < 2) throw new Error("Add the trust or business legal name before running the automatic check.");

  const jurisdiction = ent.ev?.formation_jurisdiction ?? ent.profile.details?.jurisdiction ?? null;
  const country = ent.ev?.country ?? ent.profile.country ?? null;
  const nationality = iso2(country ?? jurisdiction);
  const entityAml = await screen({ full_name: name, entity_type: "company", ...(nationality ? { nationality } : {}) });
  const now = new Date().toISOString();
  const saved = {
    legal_name: name,
    entity_type: ent.ev?.entity_type ?? ent.profile.profile_type ?? null,
    formation_jurisdiction: jurisdiction,
    address_line1: ent.ev?.address_line1 ?? ent.profile.address_line1 ?? null,
    address_line2: ent.ev?.address_line2 ?? ent.profile.address_line2 ?? null,
    city: ent.ev?.city ?? ent.profile.city ?? null,
    region: ent.ev?.region ?? ent.profile.region ?? null,
    postal_code: ent.ev?.postal_code ?? ent.profile.postal_code ?? null,
    country,
  };
  const patch = { ...saved, preparation_actor_id: userId, ...automaticEntityPatch(ent.ev, entityAml, now) };
  const result = ent.ev
    ? await d.from("entity_verifications").update(patch).eq("id", ent.ev.id).eq("updated_at", ent.ev.updated_at).select("id").single()
    : await d.from("entity_verifications").insert({ profile_id: ent.profile.id, ...patch });
  if (result.error) throw new Error("The screening finished, but the result could not be saved. Please try again.");

  await d.from("investor_onboarding_events").insert({
    onboarding_id: row.id,
    offering_id: row.offering_id,
    event: "automatic_entity_verification_run",
    actor_user_id: userId,
    detail: { entityAml, kyb: patch.kyb_status ?? "approved" },
  });
  const { reconcileAfter } = await import("@/lib/investor-onboarding.server");
  await reconcileAfter([row.id], { actorUserId: userId, trigger: "automatic_entity_verification_run" });
  // Registry record for the Company check card; evidence only, skipped when a lookup is already on file.
  const checks = await import("@/lib/entity-check.server");
  const registry = await checks.lookupIfNone(userId, onboardingId);
  // Clean screening with the company's document and tax number on file approves by itself; anything else waits for a person.
  const auto = await checks.autoApproveCompanyIfReady(ent.profile.id, { actor: userId, trigger: "automatic_entity_verification_run" });
  const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
  const notice = { ref: `${row.id}:${now}`, offeringId: row.offering_id, subjectName: name, subjectProfileId: ent.profile.id, subjectOnboardingId: row.id, path: `/ops/fund/${encodeURIComponent(row.offering_id)}/investor/${encodeURIComponent(row.id)}` };
  await notifyVerificationConfirmation({ ...notice, check: "KYB", status: auto.approved ? "approved" : patch.kyb_status ?? "approved" });
  await notifyVerificationConfirmation({ ...notice, ref: `${notice.ref}:entity`, check: "AML", status: entityAml });
  return { alreadyComplete: false, kyb: auto.approved ? "approved" : patch.kyb_status ?? "approved", entityAml, registryLookup: registry.ran ? (registry as any).status ?? null : null, autoApproved: auto.approved, waitingOn: auto.waitingOn };
}

/** Harmonious decides a business check waiting for review; approval refreshes every investment on the profile. */
export async function decideEntityVerification(userId: string, input: { onboardingId: string; action: "approve" | "decline"; screeningCleared: boolean; note: string | null }) {
  const { row, role } = await access(userId, input.onboardingId);
  const d = await db();
  const ent = await entityProfile(d, row.investment_profile_id);
  if (!ent?.ev) throw new Error("This investment has no business check to decide.");
  const decider = await entityDecider(d, userId, role, row, ent.profile.id);
  if (!decider.allowed) throw new Error(decider.reason ?? "You cannot decide this check.");
  const { managerDecisionNoteError } = await import("@/lib/manager-verification-model");
  const noteProblem = decider.asManager ? managerDecisionNoteError(input.note) : null;
  if (noteProblem) throw new Error(noteProblem);
  // Everyone who ran the automatic check or submitted the application for this profile.
  const { data: runs, error: runError } = await d.from("investor_onboarding_events").select("actor_user_id, onboarding_id, investor_onboardings!inner(investment_profile_id)")
    .eq("event", "automatic_entity_verification_run").eq("investor_onboardings.investment_profile_id", ent.profile.id);
  const { data: subs, error: submissionError } = await d.from("investment_profile_events").select("actor_id").eq("profile_id", ent.profile.id).in("event", ["entity_application_submitted", "entity_details_submitted"]);
  if (runError || submissionError || !runs || !subs) throw new Error("Preparation history could not be verified. Retry before deciding this check.");
  const preparerIds = [...((runs ?? []) as any[]).map((r) => r.actor_user_id), ...((subs ?? []) as any[]).map((r) => r.actor_id)].filter(Boolean).map(String);
  const { entityDecisionError } = await import("@/lib/entity-decision-model");
  // Someone with approval rights who also ran the check decides it as a separate, logged self-approval.
  const selfPrepared = preparerIds.includes(userId);
  if (selfPrepared) await (await import("@/lib/self-approval.server")).selfApprove(userId, "entity_verification_decision", [ent.ev.id], input.note ?? undefined);
  const facts = { action: input.action, kybStatus: ent.ev.kyb_status, amlStatus: ent.ev.entity_aml_status, screeningCleared: input.screeningCleared, deciderId: userId, preparerIds: selfPrepared ? preparerIds.filter((id) => id !== userId) : preparerIds, note: input.note };
  const err = entityDecisionError(facts);
  if (err) throw new Error(err);
  const { data: ids, error } = await d.rpc("commit_entity_review", {
    p_id: ent.ev.id, p_expected: ent.ev.updated_at, p_actor: userId,
    p_action: input.action, p_clear: input.screeningCleared, p_note: input.note,
    p_manager_offering: decider.asManager ? row.offering_id : null,
  });
  if (error) throw new Error(error.message);
  const { reconcileAfter } = await import("@/lib/investor-onboarding.server");
  await reconcileAfter(ids ?? [], { actorUserId: userId, trigger: `entity_verification_${input.action}` });
  return { ok: true, status: input.action === "approve" ? "approved" : "declined" };
}

export async function loadPriorVerification(userId: string, input: PriorInput) {
  const { row, role } = await access(userId, input.onboardingId);
  const d = await db();
  const out: { saved: number; suggested: number; aml?: string; sessionKyc?: string; kycLink?: "emailed" | "created"; kyb?: string; entityAml?: string; warnings: string[] } = { saved: 0, suggested: 0, warnings: [] };

  // 1) Fill in details through the normal investor-record path (edit window, suggestions, history).
  const p = input.person ?? {};
  const map: Record<string, string> = { legal_first_name: "firstName", legal_middle_name: "middleName", legal_last_name: "lastName", email: "email", phone: "phone", date_of_birth: "dateOfBirth", citizenship_country: "citizenship", address_line1: "addressLine1", address_line2: "addressLine2", city: "city", region: "region", postal_code: "postalCode", country: "country" };
  const person: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (map[k] && v?.trim()) person[map[k]] = v.trim();
  if (Object.keys(person).length) {
    const { updateInvestorRecord } = await import("@/lib/investor-record.server");
    const r: any = await updateInvestorRecord(userId, { onboardingId: row.id, person: person as any });
    out.saved += Number(r?.changed ?? 0); out.suggested += Number(r?.suggested ?? 0);
  }

  // 2) Keep a record of the earlier check (informational; never sets a status).
  if (row.person_id) {
    await d.from("person_kyc_requests").insert({
      person_id: row.person_id, mode: "prior", status: "recorded", created_by: userId,
      result_summary: { provider: input.provider, checkedOn: input.checkedOn, reference: input.reference ?? null, loadedBy: role, fields: Object.keys(person), info: "Details loaded from an earlier verification. Not a Harmonious verification; does not change KYC/AML status." },
    });
  }

  // 3) Entity / KYB details → Harmonious review.
  const ent = await entityProfile(d, row.investment_profile_id);
  const e = input.entity ?? {};
  if (ent && Object.values(e).some((v) => v?.trim())) {
    if (ent.ev?.kyb_status === "approved") out.warnings.push("The business is already verified, so its details weren't changed.");
    else {
      const allowed = ["legal_name", "entity_type", "formation_jurisdiction", "formation_date", "address_line1", "address_line2", "city", "region", "postal_code", "country"];
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), preparation_actor_id: userId };
      for (const k of allowed) if (e[k]?.trim()) patch[k] = e[k].trim();
      if (patch["formation_date"] && !/^\d{4}-\d{2}-\d{2}$/.test(String(patch["formation_date"]))) throw new Error("Use YYYY-MM-DD for the formation date.");
      const res = ent.ev
        ? await d.from("entity_verifications").update(patch).eq("id", ent.ev.id).eq("updated_at", ent.ev.updated_at).select("id").single()
        : await d.from("entity_verifications").insert({ profile_id: ent.profile.id, ...patch });
      if (res.error) throw new Error(res.error.message);
      out.saved += allowed.filter((k) => patch[k]).length;
    }
  }

  // 4) Reruns.
  const { data: cur } = row.person_id ? await d.from("persons").select("*").eq("id", row.person_id).maybeSingle() : { data: null };
  const now = new Date().toISOString();
  // Earlier check was done by our identity provider: apply that session's result instead of a fresh name-only search.
  if (/didit/i.test(input.provider) && cur) {
    try {
      const s = await syncProviderSession(userId, input.onboardingId, input.reference ?? null);
      if (s.aml) out.aml = s.aml;
      out.sessionKyc = s.kyc ?? undefined;
      if (!s.applied && s.reason) out.warnings.push(`Verification session not applied: ${s.reason}.`);
      input = { ...input, rerun: { ...input.rerun, aml: false } };
    } catch (e) { out.warnings.push((e as Error).message); }
  }
  if (input.rerun.aml) {
    if (!cur) out.warnings.push("No person on this investment to screen.");
    else {
      const fullName = [cur.legal_first_name, cur.legal_middle_name, cur.legal_last_name].filter(Boolean).join(" ");
      if (!fullName) out.warnings.push("Add the legal name before screening.");
      else {
        const nat = iso2(cur.citizenship_country);
        const st = await screen({ full_name: fullName, ...(cur.date_of_birth ? { date_of_birth: cur.date_of_birth } : {}), ...(nat ? { nationality: nat } : {}) });
        await d.from("persons").update({ aml_status: st, aml_screened_at: now }).eq("id", cur.id);
        await d.from("person_kyc_requests").insert({ person_id: cur.id, mode: "document", status: "completed", aml_status: st, created_by: userId, result_summary: { rerunAfterPriorLoad: true, provider: input.provider, note: "Screening rerun from loaded details. Not full identity verification." } });
        out.aml = st;
        if (st === "approved") { const { recheckTinsForPerson } = await import("@/lib/account-connect.server"); await recheckTinsForPerson(cur.id); }
      }
    }
  }
  if (input.rerun.kycLink) {
    if (!cur?.email) out.warnings.push("Add an email so the identity check link can be sent.");
    else {
      const { sendPersonKycLink } = await import("@/lib/person-kyc-link.server");
      const r = await sendPersonKycLink(cur, userId);
      out.kycLink = r.emailed ? "emailed" : "created";
      if (cur.kyc_status === "not_started") await d.from("persons").update({ kyc_status: "pending" }).eq("id", cur.id);
    }
  }
  if (input.rerun.kyb) {
    const fresh = await entityProfile(d, row.investment_profile_id);
    if (!fresh) out.warnings.push("This investment isn't through a business or trust, so there's no business check.");
    else {
      const name = fresh.ev?.legal_name ?? fresh.profile.legal_name;
      if (!name) out.warnings.push("Add the entity legal name before rerunning the business check.");
      else {
        const nat = iso2(fresh.ev?.country ?? fresh.ev?.formation_jurisdiction);
        const st = await screen({ full_name: name, entity_type: "company", ...(nat ? { nationality: nat } : {}) });
        const patch = { ...automaticEntityPatch(fresh.ev, st, new Date().toISOString()), preparation_actor_id: userId };
        const saved = fresh.ev
          ? await d.from("entity_verifications").update(patch).eq("id", fresh.ev.id).eq("updated_at", fresh.ev.updated_at).select("id").single()
          : await d.from("entity_verifications").insert({ profile_id: fresh.profile.id, legal_name: name, ...patch });
        if (saved.error) throw new Error("The screening could not be saved. Refresh before retrying.");
        out.entityAml = st; out.kyb = fresh.ev?.kyb_status === "approved" ? "approved" : "review";
      }
    }
  }

  await d.from("investor_onboarding_events").insert({ onboarding_id: row.id, offering_id: row.offering_id, event: "prior_verification_loaded", actor_user_id: userId, detail: { provider: input.provider, checkedOn: input.checkedOn, rerun: input.rerun, aml: out.aml ?? null, kyb: out.kyb ?? null } });
  const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
  const notice = { ref: `${row.id}:${now}`, offeringId: row.offering_id, subjectOnboardingId: row.id, path: `/ops/fund/${encodeURIComponent(row.offering_id)}/investor/${encodeURIComponent(row.id)}` };
  await notifyVerificationConfirmation({ ...notice, check: "AML", status: out.aml, subjectPersonId: row.person_id });
  await notifyVerificationConfirmation({ ...notice, check: "KYB", status: out.kyb, subjectProfileId: row.investment_profile_id });
  await notifyVerificationConfirmation({ ...notice, ref: `${notice.ref}:entity`, check: "AML", status: out.entityAml, subjectProfileId: row.investment_profile_id });
  return out;
}
