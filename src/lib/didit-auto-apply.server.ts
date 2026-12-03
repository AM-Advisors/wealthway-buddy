// Didit is Harmonious' KYC/KYB/AML provider. When an investor's Didit session
// is Approved, its verified identity details and screening results are
// accepted onto the person record automatically (no reviewer step). Sessions
// that are In Review/Declined are never auto-approved. Every change is logged.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchDiditSessionDecision } from "@/lib/didit.server";
import { mergeVerifiedPersonFields } from "@/lib/kyc-person-backfill";
import { unresolvedAmlHits } from "@/lib/aml-match-model";
import { deliveredDiditDecision, pendingReviewStatusUpdate } from "@/lib/didit-delivered-decision";

const db = () => supabaseAdmin as any;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const approved = (v: unknown) => String(v ?? "").toLowerCase() === "approved";

/** Stored payloads are usable only when the callback authenticated the entire body (not just its status). */
async function linkedDecision(sessionId: string, delivered: Record<string, any> | null = null) {
  const direct = deliveredDiditDecision(delivered, sessionId);
  if (direct) return direct;
  const { data, error } = await db().from("didit_webhook_events").select("payload,status")
    .eq("session_id", sessionId).in("webhook_type", ["status.updated", "data.updated"])
    .order("received_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("verification_evidence_read_failed");
  const stored = data?.payload?.['_harmonious_full_payload_verified'] === true
    ? deliveredDiditDecision(data.payload, sessionId) : null;
  return stored ?? await fetchDiditSessionDecision(sessionId);
}

export function extractDiditDetails(d: any) {
  const id = (Array.isArray(d?.id_verifications) ? d.id_verifications[0] : d?.id_verification) ?? {};
  const addr = id?.parsed_address ?? {};
  const aml = Array.isArray(d?.aml_screenings) ? d.aml_screenings : d?.aml ? [d.aml] : [];
  const amlHits = aml.reduce((n: number, a: any) => n + unresolvedAmlHits(a?.hits).length, 0);
  const amlStatus = !aml.length ? null : aml.every((a: any) => approved(a?.status)) && amlHits === 0 ? "approved" : "review";
  const iso = (v: unknown) => (s(v) && /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : null);
  return {
    sessionApproved: approved(d?.status),
    idApproved: approved(id?.status),
    amlStatus,
    amlCompleted: aml.length > 0 && aml.every((a: any) => ["approved", "in review", "in_review", "review"].includes(String(a?.status ?? "").toLowerCase())),
    amlHits: aml.flatMap((a: any) => unresolvedAmlHits<any>(a?.hits).map((h: any) => ({
      caption: s(h?.caption), datasets: [].concat(h?.datasets ?? []).map(String), countries: [].concat(h?.properties?.country ?? []).map(String),
      birthDates: [].concat(h?.properties?.birthDate ?? []).map(String), matchScore: typeof h?.match_score === "number" ? h.match_score : null,
      pep: Boolean(h?.pep) || [].concat(h?.datasets ?? []).some((d: any) => /pep/i.test(String(d))), lists: [], summary: null,
    }))),
    fields: {
      legal_first_name: s(id?.first_name),
      legal_last_name: s(id?.last_name),
      date_of_birth: iso(id?.date_of_birth),
      citizenship_country: s(id?.nationality),
      address_line1: s(addr?.street_1),
      address_line2: s(addr?.street_2),
      city: s(addr?.city),
      region: s(addr?.region),
      postal_code: s(addr?.postal_code),
      country: s(addr?.country),
    } as any,
  };
}

/** In Review sessions mark untouched person statuses "review" (never approval), logged and reconciled. */
async function markPendingReview(ob: { id: string; offering_id: string; person_id: string | null }, decision: any, actorUserId: string | null) {
  if (!ob.person_id || decision?.session_kind === "business") return;
  const { data: person, error } = await db().from("persons").select("id, kyc_status, aml_status, merged_into_person_id").eq("id", ob.person_id).maybeSingle();
  if (error) throw new Error("verification_person_read_failed");
  if (!person || person.merged_into_person_id) return;
  const update: Record<string, string> = pendingReviewStatusUpdate(decision?.status, person);
  if (!Object.keys(update).length) return;
  const { error: writeError } = await db().from("persons").update({ ...update, updated_at: new Date().toISOString() }).eq("id", person.id);
  if (writeError) throw new Error("verification_person_write_failed");
  await db().from("investor_record_changes").insert(Object.entries(update).map(([field, to]) => ({
    offering_id: ob.offering_id, onboarding_id: ob.id, subject_table: "persons", subject_id: person.id, field,
    old_value: (person as any)[field] ?? null, new_value: to, source: "provider", actor_user_id: actorUserId, manager_visible: true,
  })));
  await reconcileLinkedReadiness(ob as any);
}

/** Applies an approved Didit session to the onboarding's person. Idempotent. */
export async function autoApplyDiditForOnboarding(onboardingId: string, actorUserId: string | null = null, delivered: Record<string, any> | null = null) {
  const { data: ob, error: readError } = await db().from("investor_onboardings")
    .select("id, offering_id, person_id, investment_profile_id, questionnaire_didit_session_id")
    .eq("id", onboardingId).is("removed_at", null).maybeSingle();
  if (readError) throw new Error("verification_investment_read_failed");
  if (!ob?.questionnaire_didit_session_id) return { applied: false, reason: "no linked identity check" };
  const decision = await linkedDecision(ob.questionnaire_didit_session_id, delivered);
  if (!decision) return { applied: false, reason: "identity-check result unavailable" };
  const x = extractDiditDetails(decision);
  const { normalizeDiditDecision } = await import("@/lib/kyc-verification");
  const normalized = normalizeDiditDecision(decision);
  const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
  const notice = { ref: ob.questionnaire_didit_session_id, offeringId: ob.offering_id, path: `/ops/fund/${encodeURIComponent(ob.offering_id)}?tab=investors` };
  try {
    await notifyVerificationConfirmation({ ...notice, check: "KYC", status: normalized.providerStatus });
    await notifyVerificationConfirmation({ ...notice, check: "AML", status: normalized.aml.status });
  } catch { console.error("[didit-auto] confirmation_notice_failed"); }
  if (!x.sessionApproved) {
    await markPendingReview(ob, decision, actorUserId);
    return { applied: false, handled: true, reason: `identity-check status ${(decision as any).status ?? "unknown"}` };
  }

  const { captureVerifiedTaxIdentifiers } = await import("@/lib/verified-tax-identifier.server");
  if (decision['session_kind'] === 'business') {
    const tax = await captureVerifiedTaxIdentifiers({ decision, sessionId: ob.questionnaire_didit_session_id, onboardingId: ob.id, actorUserId });
    return { applied: true, changed: tax.filled };
  }
  if (!x.idApproved) return { applied: false, reason: "identity document not approved" };
  if (!ob.person_id) return { applied: false, reason: "no linked person" };

  const { data: person, error: personError } = await db().from("persons").select("*").eq("id", ob.person_id).maybeSingle();
  if (personError) throw new Error("verification_person_read_failed");
  if (!person || person.merged_into_person_id) return { applied: false, reason: "person not available" };
  const now = new Date().toISOString();
  // Shared verified write-back rule set (verified-wins mode): approved facts
  // replace differing values, address moves only as a complete group, and
  // every write is logged below.
  const fields: Record<string, string | null> = { ...x.fields };
  if (!person.residence_country && x.fields.country) fields["residence_country"] = x.fields.country;
  const merged = mergeVerifiedPersonFields(person, fields, "verified-wins");
  const update: any = { ...merged.update };
  const changes: any[] = merged.filledFields.map((field) => ({
    field,
    from: person[field] ?? null,
    to: merged.update[field],
  }));
  if (person.kyc_status !== "approved") { update.kyc_status = "approved"; update.kyc_verified_at = now; update.identity_verified_at = now; changes.push({ field: "kyc_status", from: person.kyc_status, to: "approved" }); }
  let amlAuto = false;
  if (x.amlStatus === "review" && person.aml_status !== "approved") {
    const { autoScreeningDecision } = await import("@/lib/aml-match-model");
    const dob = (fields["date_of_birth"] as string | null) ?? person.date_of_birth ?? null;
    const country = (fields["citizenship_country"] as string | null) ?? person.citizenship_country ?? person.residence_country ?? null;
    if (autoScreeningDecision({ completed: x.amlCompleted, person: { fullName: null, dateOfBirth: dob, country }, hits: x.amlHits as any }) === "auto_clear") {
      x.amlStatus = "approved"; amlAuto = true;
    }
  }
  if (x.amlStatus && person.aml_status !== x.amlStatus) {
    update.aml_status = x.amlStatus;
    if (x.amlStatus === "approved") update.aml_screened_at = now;
    changes.push({ field: "aml_status", from: person.aml_status, to: x.amlStatus });
  }
  if (!changes.length) {
    const tax = await captureVerifiedTaxIdentifiers({ decision, sessionId: ob.questionnaire_didit_session_id, personId: person.id, actorUserId, identityApproved: x.idApproved && person.kyc_status === 'approved' });
    await reconcileLinkedReadiness(ob);
    return { applied: true, changed: tax.filled };
  }
  update.updated_at = now;
  const { error } = await db().from("persons").update(update).eq("id", person.id);
  if (error) throw new Error(error.message);
  await captureVerifiedTaxIdentifiers({ decision, sessionId: ob.questionnaire_didit_session_id, personId: person.id, actorUserId, identityApproved: x.idApproved && (update.kyc_status ?? person.kyc_status) === 'approved' });
  await db().from("investor_record_changes").insert(changes.map((c) => ({
    offering_id: ob.offering_id, onboarding_id: ob.id, subject_table: "persons", subject_id: person.id, field: c.field,
    old_value: c.from, new_value: c.to, source: "provider", actor_user_id: actorUserId,
    manager_visible: c.field !== "date_of_birth",
  })));
  await db().from("person_onboarding_events").insert({
    person_id: person.id, from_state: person.onboarding_state ?? null, to_state: person.onboarding_state ?? "kyc_pending",
    actor_kind: "provider", actor_user_id: actorUserId,
    reason: amlAuto ? "Approved identity check applied automatically; screening cleared automatically (no real match)" : "Approved identity check applied automatically",
    detail: { fields: changes.map((c) => c.field), aml: x.amlStatus, aml_automatic: amlAuto, aml_hits: x.amlHits.length },
  });
  // Keep the staff screening history in step with the applied identity check.
  try {
    await db().from("person_kyc_requests").insert({
      person_id: person.id, mode: "link", status: "completed", session_id: ob.questionnaire_didit_session_id,
      id_status: "approved", aml_status: update.aml_status ?? person.aml_status ?? null, created_by: actorUserId,
      result_summary: { note: "Full identity check applied", amlHits: x.amlHits.length, amlAutomatic: amlAuto },
    });
  } catch (e) { console.error("[didit-auto] history", (e as Error).message); }
  await reconcileLinkedReadiness(ob);
  if ((update.aml_status ?? person.aml_status) === "review") {
    try {
      const { notifyFundManagers } = await import("@/lib/client-work-notify.server");
      await notifyFundManagers(ob.offering_id, "information_required", "Investor compliance screening follow-up", `/fund/${encodeURIComponent(ob.offering_id)}?tab=investors`, `aml-review:${person.id}`);
    } catch (e) { console.error("[didit-auto] manager screening notice", (e as Error).message); }
  }
  const kycNow = update.kyc_status ?? person.kyc_status;
  const amlNow = update.aml_status ?? person.aml_status;
  if (kycNow === "approved" && amlNow === "approved") {
    try {
      const { notifyComplianceClear } = await import("@/lib/ops-slack-notify.server");
      const name = [person.legal_first_name, person.legal_last_name].filter(Boolean).join(" ") || person.email || "Investor";
      await notifyComplianceClear({ personId: person.id, personName: name, offeringId: ob.offering_id });
    } catch (e) { console.error("[didit-auto] compliance notify", (e as Error).message); }
  }
  return { applied: true, changed: changes.length };
}

/** Applies every onboarding linked to the given Didit session. */
export async function autoApplyDiditSession(sessionId: string | null, delivered: Record<string, any> | null = null) {
  if (!sessionId) return { linked: 0, applied: 0, failed: 0 };
  const { data, error } = await db().from("investor_onboardings").select("id").eq("questionnaire_didit_session_id", sessionId).is("removed_at", null).limit(101);
  if (error) throw new Error("verification_links_read_failed");
  if ((data ?? []).length > 100) throw new Error("verification_link_limit_exceeded");
  let applied = 0, handled = 0;
  for (const r of (data ?? []) as any[]) {
    try {
      const res: any = await autoApplyDiditForOnboarding(r.id, null, delivered);
      if (res.applied) applied++; else if (res.handled) handled++;
    } catch { console.error("[didit-auto] linked_write_failed"); }
  }
  return { linked: (data ?? []).length, applied, failed: (data ?? []).length - applied - handled };
}

async function reconcileLinkedReadiness(ob: { id: string }) {
  // Do not use best-effort reconcileAfter here: swallowed failures would acknowledge an incomplete write-back.
  const { reconcileInvestmentReadiness } = await import("@/lib/investor-onboarding.server");
  await reconcileInvestmentReadiness(ob.id, { actorUserId: null, trigger: "didit_auto_apply" });
}

/** Bounded safety net: failed/unhandled Approved and In Review events rotate by last attempt, and only recorded links can write. */
export async function reconcileUnappliedDiditSessions(limit = 20) {
  const d = db();
  const { data, error } = await d.from("didit_webhook_events").select("event_id,session_id,error")
    .in("status", ["Approved", "In Review"]).in("webhook_type", ["status.updated", "data.updated"])
    .is("application_id", null)
    .or("processed_at.is.null,error.not.is.null")
    .order("processed_at", { ascending: true, nullsFirst: true }).order("received_at", { ascending: true })
    .limit(Math.max(1, Math.min(20, limit)));
  if (error) throw new Error("verification_recovery_read_failed");
  const out = { attempted: 0, applied: 0, pending: 0 };
  const deadline = Date.now() + 10000;
  for (const event of data ?? []) {
    if (Date.now() >= deadline) break;
    out.attempted++;
    // The manual drain cannot declare an unrelated account-gate failure resolved.
    let failure: string | null = String(event.error ?? "").startsWith("account_") ? event.error : null;
    try {
      // Read latest evidence, never replay an older approval over a later review.
      const result = await autoApplyDiditSession(event.session_id);
      out.applied += result.applied;
      if (result.failed) failure = "manual_verification_write_incomplete";
      else if (!result.linked) failure = event.error ?? "awaiting_recorded_investor_link";
    } catch { failure = "manual_verification_recovery_failed"; }
    if (failure) out.pending++;
    const saved = await d.from("didit_webhook_events").update({
      processed_at: new Date().toISOString(), error: failure,
    }).eq("event_id", event.event_id);
    if (saved.error) throw new Error("verification_recovery_log_failed");
  }
  return out;
}

/**
 * Approved account identity check: fill still-blank person details from the
 * verified session (fill-blank mode, so typed answers stay), fill a blank email
 * from the same confirmed login, and mark the person verified. Runs for staff
 * approvals and provider approvals alike, whatever stage the person's
 * investments are in, so the person record never lags the check. Logged.
 */
export async function applyApprovedAccountCheck(
  personId: string | null, sessionId: string | null, actorUserId: string | null,
  opts: { loginUserId?: string | null; fallbackDateOfBirth?: string | null } = {},
) {
  if (!personId || !sessionId) return { applied: false };
  const { personKycAfterApprovedCheck, mayFillPersonEmail } = await import("@/lib/person-identity-model");
  let decision: any = null;
  try { decision = await fetchDiditSessionDecision(sessionId); } catch (e) { console.error("[didit-auto] account decision", (e as Error).message); }
  const x = decision ? extractDiditDetails(decision) : null;
  const { data: person } = await db().from("persons").select("*").eq("id", personId).maybeSingle();
  if (!person || person.merged_into_person_id) return { applied: false };
  const now = new Date().toISOString();
  const { legal_first_name: _f, legal_last_name: _l, ...facts } = (x?.fields ?? {}) as Record<string, string | null>;
  if (facts["country"]) facts["residence_country"] = facts["country"];
  const dobFallback = String(opts.fallbackDateOfBirth ?? "").slice(0, 10);
  if (!facts["date_of_birth"] && /^\d{4}-\d{2}-\d{2}$/.test(dobFallback)) facts["date_of_birth"] = dobFallback;
  const merged = mergeVerifiedPersonFields(person, facts, "fill-blank");
  const update: any = { ...merged.update };
  const byStaff = !!actorUserId;
  const kyc = personKycAfterApprovedCheck(person.kyc_status ?? null, byStaff);
  if (kyc) Object.assign(update, { kyc_status: kyc, kyc_verified_at: person.kyc_verified_at ?? now, identity_verified_at: person.identity_verified_at ?? now });
  if (x?.amlStatus === "approved" && person.aml_status !== "approved") Object.assign(update, { aml_status: "approved", aml_screened_at: now });
  const loginUserId = opts.loginUserId ?? null;
  if (loginUserId && !String(person.email ?? "").trim()) {
    try {
      const { data: u } = await db().auth.admin.getUserById(loginUserId);
      const loginEmail = String(u?.user?.email ?? "").trim().toLowerCase() || null;
      const { data: others } = loginEmail
        ? await db().from("persons").select("id").neq("id", personId).ilike("email", loginEmail).limit(1)
        : { data: [] };
      if (mayFillPersonEmail({
        personEmail: person.email ?? null, personSecondaryEmail: person.secondary_email ?? null, personUserId: person.user_id ?? null,
        loginUserId, loginEmail, loginConfirmed: !!u?.user?.email_confirmed_at, usedByOtherPerson: (others ?? []).length > 0,
      })) update.email = loginEmail;
    } catch (e) { console.error("[didit-auto] login email", (e as Error).message); }
  }
  const fields = Object.keys(update);
  const captureTax = async () => {
    if (!decision || !x?.sessionApproved || !x.idApproved) return { filled: 0 };
    const { captureVerifiedTaxIdentifiers } = await import('@/lib/verified-tax-identifier.server');
    return captureVerifiedTaxIdentifiers({ decision, sessionId, personId, actorUserId, identityApproved: (kyc ?? person.kyc_status) === 'approved' });
  };
  if (!fields.length) return { applied: true, changed: (await captureTax()).filled };
  update.updated_at = now;
  const { error } = await db().from("persons").update(update).eq("id", personId);
  if (error) throw new Error(error.message);
  await captureTax();
  const logged = fields.filter((f) => !["kyc_verified_at", "identity_verified_at", "aml_screened_at"].includes(f));
  if (logged.length) {
    await db().from("investor_record_changes").insert(logged.map((f) => ({
      subject_table: "persons", subject_id: personId, field: f, old_value: person[f] ?? null, new_value: update[f],
      source: byStaff ? "identity_check_staff" : "provider", actor_user_id: actorUserId, manager_visible: f !== "date_of_birth",
    })));
  }
  await db().from("person_onboarding_events").insert({
    person_id: personId, from_state: person.onboarding_state ?? null, to_state: person.onboarding_state ?? "kyc_pending",
    actor_kind: byStaff ? "staff" : "provider", actor_user_id: actorUserId,
    reason: byStaff ? "Staff-approved identity check applied to blank details" : "Approved identity check applied to the person record",
    detail: { fields, session: sessionId },
  });
  if (person.user_id) {
    try {
      const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server");
      await reconcileReadinessForSubjects({ investorUserId: person.user_id }, "account_identity_applied");
    } catch (e) { console.error("[didit-auto] readiness", (e as Error).message); }
  }
  return { applied: true, changed: fields.length };
}
