// Server-only: account-level identity verification that gates every non-staff account.
// Investment-level KYC (kyc_verifications) stays separate; an approved one counts here.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ACCOUNT_KYC_DECIDERS, accountStatusFromProvider, expiredKind, gateOpen, isSessionDecisionFor, limitedAccessWhileInReview, personProviderCheckOpensAccount, resolveGate, type AccountCheckStatus } from "@/lib/account-kyc-model";
import { managerDecisionNoteError, type ManagerVerificationScope } from "@/lib/manager-verification-model";
export { isAccountDecisionEvent } from "@/lib/account-kyc-model";

const db = () => supabaseAdmin as any;
const now = () => new Date().toISOString();
const DIDIT_SESSION_URL = "https://verification.didit.me/v2/session/";

function decisionSummary(n: any) {
  return {
    document: { type: n.document.documentType, country: n.document.issuingCountry, last4: n.document.numberLast4, expires: n.document.expirationDate },
    liveness: n.liveness.status,
    faceMatch: n.faceMatch.status,
    address: n.proofOfAddress.status,
    aml: { status: n.aml.status, hits: n.aml.hitCount },
  };
}

async function roles(uid: string): Promise<string[]> {
  const { data } = await db().from("user_roles").select("role").eq("user_id", uid);
  return ((data ?? []) as any[]).map((r) => String(r.role));
}

async function grandfathered(uid: string): Promise<boolean> {
  const { data: apps } = await db().from("investor_applications").select("id").eq("user_id", uid);
  const appIds = ((apps ?? []) as any[]).map((a) => a.id);
  const { personForUser } = await import("@/lib/kyc-verification.server");
  const person = await personForUser(uid);
  const ors = [appIds.length ? `application_id.in.(${appIds.join(",")})` : null, person?.["id"] ? `person_id.eq.${person["id"]}` : null].filter(Boolean);
  if (!ors.length) return false;
  const { data } = await db().from("kyc_verifications").select("id").eq("status", "approved").or(ors.join(",")).limit(1);
  if ((data ?? []).length > 0) return true;
  // A completed provider check staff attached to this person (before they had a login) counts too.
  if (!person?.["id"]) return false;
  const { data: reqs } = await db().from("person_kyc_requests").select("mode, status, id_status, session_id").eq("person_id", person["id"]).eq("mode", "link").limit(20);
  return personProviderCheckOpensAccount(person, (reqs ?? []) as any[]);
}

async function latest(uid: string) {
  const { data } = await db().from("account_identity_checks").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as any;
}

async function logEvent(c: any, event: string, from: string | null, to: string | null, actor: string | null, note: string | null = null) {
  await db().from("account_identity_check_events").insert({ check_id: c.id, user_id: c.user_id, event, from_status: from, to_status: to, note, actor_user_id: actor });
}

/**
 * An approved check saved under a login is attached to that login's person record, only when the
 * login has exactly one live person. Keeps every screen reading the same approval. Logged.
 */
async function attachApprovedCheckToPerson(c: any, actor: string | null): Promise<string | null> {
  if (c.person_id) return String(c.person_id);
  if (!c.user_id) return null;
  try {
    const { data } = await db().from("persons").select("id, merged_into_person_id").eq("user_id", c.user_id).limit(5);
    const { onlyPersonFor } = await import("@/lib/distribution-alignment");
    const personId = onlyPersonFor((data ?? []) as any[]);
    if (!personId) return null;
    const { error } = await db().from("account_identity_checks").update({ person_id: personId, updated_at: now() }).eq("id", c.id).is("person_id", null);
    if (error) return null;
    await logEvent(c, "person_linked", "approved", "approved", actor, "Attached to the login's only person record");
    return personId;
  } catch (e) { console.error("[account-kyc] person link", e instanceof Error ? e.message : String(e)); return null; }
}

export async function accountKycStatus(uid: string) {
  const [r, l] = await Promise.all([roles(uid), latest(uid)]);
  let state = resolveGate({ roles: r, grandfathered: false, latest: (l?.status ?? null) as AccountCheckStatus | null });
  if (!gateOpen(state) && (await grandfathered(uid))) state = "approved";
  const limited = !gateOpen(state) && limitedAccessWhileInReview(l);
  return { state, open: gateOpen(state), limited, declineNote: l?.status === "declined" || l?.status === "sent_back" ? (l?.decision_note ?? null) : null, expired: l?.status === "expired", expiredKind: expiredKind(l) };
}

/** Throws unless the account may use the platform. Used by the server-side gate. */
export async function assertAccountVerified(uid: string, opts: { allowLimited?: boolean } = {}) {
  const { isGloballyBlocked } = await import("@/lib/user-access.server");
  if (await isGloballyBlocked(uid)) throw new Response("Access revoked", { status: 403 });
  const s = await accountKycStatus(uid);
  if (s.open) return;
  if (s.limited && opts.allowLimited !== false) return;
  throw new Response(s.limited ? "This step opens once your identity review is complete." : "Identity verification required", { status: 403 });
}

export async function startAccountCheck(uid: string, origin: string) {
  const s = await accountKycStatus(uid);
  if (s.open) return { url: null as string | null, done: true };
  const key = process.env["DIDIT_API_KEY"]?.trim();
  const { diditWorkflowId, personForUser } = await import("@/lib/kyc-verification.server");
  const workflowId = diditWorkflowId();
  if (!key || !workflowId) throw new Error("Identity verification isn't available right now. Please contact Harmonious.");
  let c = await latest(uid);
  if (c && ["pending", "not_started"].includes(c.status) && c.session_url) return { url: String(c.session_url), done: false };
  if (c?.status === "review") throw new Error("Your check is with our compliance team.");
  const person = await personForUser(uid);
  const vendor = `acct:${crypto.randomUUID()}`;
  const ins = await db().from("account_identity_checks").insert({ user_id: uid, person_id: person?.["id"] ?? null, vendor_data: vendor, status: "not_started" }).select("*").single();
  if (ins.error) throw new Error("Couldn't start the identity check.");
  c = ins.data;
  const { buildDiditPrefill } = await import("@/lib/kyc-verification");
  const prefill = buildDiditPrefill(person as any);
  const { createSessionWithPrefillFallback } = await import("@/lib/kyc-verification");
  const res = await createSessionWithPrefillFallback(DIDIT_SESSION_URL, key, { workflow_id: workflowId, vendor_data: vendor, metadata: { account_check: c.id }, callback: `${origin}/verify-identity` }, prefill);
  const text = res.text;
  if (!res.ok) { console.error("[account-kyc] session failed", res.status, text.slice(0, 300)); throw new Error("Couldn't start identity verification. Please try again shortly."); }
  const p = JSON.parse(text);
  const url = p.url ?? p.session_url ?? p.verification_url;
  if (!url) throw new Error("The identity provider didn't return a link.");
  await db().from("account_identity_checks").update({ session_id: p.session_id ? String(p.session_id) : null, session_url: url, status: "pending", updated_at: now() }).eq("id", c.id);
  await logEvent(c, "started", "not_started", "pending", uid);
  return { url: String(url), done: false };
}

/** Apply a provider decision (webhook or poll). Approved / review / declined / expired. */
export async function applyAccountDecision(c: any, decision: Record<string, any>) {
  if (!isSessionDecisionFor(c, decision)) return c; // never let a non-result payload change the check
  const { normalizeDiditDecision, evaluateDocumentExpiry } = await import("@/lib/kyc-verification");
  const n = normalizeDiditDecision(decision);
  // A later data update can add a verified number without changing an already
  // approved check. Preserve the decision and fill only the exact person's vault.
  if (c.status === 'approved' && c.person_id && c.session_id && n.providerStatus === 'approved') {
    const { captureVerifiedTaxIdentifiers } = await import('@/lib/verified-tax-identifier.server');
    await captureVerifiedTaxIdentifiers({ decision, sessionId: String(c.session_id), personId: c.person_id, identityApproved: true });
  }
  let reviewDetails: any = null;
  try {
    const { buildReviewDetails } = await import("@/lib/kyc-review-model");
    reviewDetails = buildReviewDetails(decision);
    if (reviewDetails) await db().from("account_identity_checks").update({ review_details: reviewDetails }).eq("id", c.id);
  } catch (e) { console.error("[account-kyc] review details", e instanceof Error ? e.message : String(e)); }
  if (["approved", "declined"].includes(c.status) && c.decided_by) return c; // human decision stands
  const exp = evaluateDocumentExpiry({ expirationDate: n.document.expirationDate, verificationDate: new Date() });
  let to: AccountCheckStatus = accountStatusFromProvider(n.providerDecision, n.providerStatus);
  if (exp.expired) to = "expired";
  let selfDupNote: string | null = null;
  if (to === "review" || to === "pending") {
    try {
      const { buildReviewDetails } = await import("@/lib/kyc-review-model");
      const rd: any = buildReviewDetails(decision);
      const { isBenignSelfDuplicate } = await import("@/lib/person-identity-model");
      let personLegalName: string | null = null;
      if (c.person_id) {
        const { data: p } = await db().from("persons").select("legal_first_name, legal_last_name").eq("id", c.person_id).maybeSingle();
        personLegalName = p ? `${p.legal_first_name ?? ""} ${p.legal_last_name ?? ""}`.trim() : null;
      }
      const amlDone = rd?.aml == null || rd.aml.status === "pass";
      if (rd && amlDone && isBenignSelfDuplicate({
        warnings: [...(rd.warnings ?? []), ...(n.warnings ?? [])].map(String),
        livenessStatus: rd.liveness?.status ?? null, faceMatchStatus: rd.faceMatch?.status ?? null,
        amlHits: amlDone ? 0 : n.aml.hitCount, documentExpired: exp.expired,
        idFullName: rd.idDocument?.fullName ?? null, personLegalName,
      }) && String(n.providerStatus ?? "").toLowerCase() !== "pending" && rd.status !== "In Progress") {
        to = "approved";
        selfDupNote = "Same verified person on another account; accounts kept separate.";
      }
    } catch (e) { console.error("[account-kyc] self-duplicate", e instanceof Error ? e.message : String(e)); }
  }
  if (to === c.status) return c;
  const summary = decisionSummary(n);
  await db().from("account_identity_checks").update({ status: to, decision_summary: summary, warnings: n.warnings.slice(0, 20), updated_at: now() }).eq("id", c.id);
  await logEvent(c, "provider_decision", c.status, to, null, selfDupNote);
  if (c.status === "review") await emailReviewOutcome(c, to, null);
  if (to === "approved") {
    c.person_id = await attachApprovedCheckToPerson(c, null);
    try { const { fanOutPersonIdentity } = await import("@/lib/person-identity.server"); await fanOutPersonIdentity(c.person_id ?? null, c.session_id ? String(c.session_id) : null, null); }
    catch (e) { console.error("[account-kyc] fan-out", e instanceof Error ? e.message : String(e)); }
  }
  const { notifyVerificationConfirmation } = await import("@/lib/ops-slack-notify.server");
  const reviewPath = c.user_id ? `/ops/investors/${encodeURIComponent(c.user_id)}?tab=identity` : "/ops/security-compliance?section=overview";
  const fallbackSubjectName = typeof reviewDetails?.idDocument?.fullName === "string" && reviewDetails.idDocument.fullName.trim() ? reviewDetails.idDocument.fullName.trim() : null;
  await notifyVerificationConfirmation({ check: "KYC", status: to, ref: c.id, subjectUserId: c.user_id, subjectPersonId: c.person_id ?? null, fallbackSubjectName, account: true, path: reviewPath });
  await notifyVerificationConfirmation({ check: "AML", status: n.aml.status, ref: c.id, subjectUserId: c.user_id, subjectPersonId: c.person_id ?? null, fallbackSubjectName, account: true, path: reviewPath });
  return { ...c, status: to };
}

export async function accountCheckByProviderRef(vendorData: string | null, sessionId: string | null) {
  if (vendorData?.startsWith("acct:")) { const { data } = await db().from("account_identity_checks").select("*").eq("vendor_data", vendorData).maybeSingle(); if (data) return data; }
  if (sessionId) { const { data } = await db().from("account_identity_checks").select("*").eq("session_id", sessionId).maybeSingle(); if (data) return data; }
  return null;
}

export async function reconcileAccountCheck(uid: string) {
  const c = await latest(uid);
  // Provider-sourced review is re-read too, so a check wrongly moved to review recovers on "Check again".
  if (c?.session_id && (c.status === "pending" || !c.review_details || (c.status === "review" && !c.decided_by))) {
    const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
    const d = await fetchDiditSessionDecision(String(c.session_id));
    if (d) await applyAccountDecision(c, d);
  }
  return accountKycStatus(uid);
}

async function assertDecider(uid: string) {
  if (!(await roles(uid)).some((r) => ACCOUNT_KYC_DECIDERS.includes(r))) throw new Error("Only Harmonious compliance can review identity checks.");
}

/** Load a check only after the caller's staff role or exact-fund manager relationship has been proved. */
async function reviewerCheck(uid: string, checkId: string, scope?: ManagerVerificationScope) {
  if (scope) {
    const { assertManagerVerificationCheck } = await import("@/lib/manager-verification-access.server");
    return (await assertManagerVerificationCheck(uid, scope, checkId)).check;
  }
  await assertDecider(uid);
  const { data: c } = await db().from("account_identity_checks").select("*").eq("id", checkId).maybeSingle();
  if (!c) throw new Error("Check not found.");
  return c;
}

export async function accountCheckQueue(uid: string) {
  await assertDecider(uid);
  const { data } = await db().from("account_identity_checks").select("id, user_id, status, decision_summary, review_details, warnings, decision_note, created_at, updated_at, decided_at").order("updated_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as any[];
  const emails = new Map<string, string>();
  await Promise.all([...new Set(rows.map((r) => r.user_id))].map(async (id) => { const { data: u } = await db().auth.admin.getUserById(id); if (u?.user?.email) emails.set(id, u.user.email); }));
  const { samePersonCandidate } = await import("@/lib/person-identity-model");
  const fp = (r: any) => ({ dateOfBirth: r.review_details?.idDocument?.dateOfBirth ?? null, idLast4: r.review_details?.idDocument?.numberLast4 ?? null, livenessStatus: r.review_details?.liveness?.status ?? null, faceMatchStatus: r.review_details?.faceMatch?.status ?? null });
  const { data: ps } = await db().from("account_identity_checks").select("id, person_id").in("id", rows.map((r) => r.id));
  const personOf = new Map(((ps ?? []) as any[]).map((p) => [p.id, p.person_id]));
  const pids = [...new Set([...personOf.values()].filter(Boolean))];
  const { data: persons } = pids.length ? await db().from("persons").select("id, legal_first_name, legal_last_name").in("id", pids) : { data: [] };
  const nameOf = new Map(((persons ?? []) as any[]).map((p) => [p.id, `${p.legal_first_name ?? ""} ${p.legal_last_name ?? ""}`.trim()]));
  return rows.map((r) => {
    // Staff hint only: matching date of birth + ID number, never name. Accounts stay separate.
    const samePerson = rows.filter((o) => o.id !== r.id && o.user_id !== r.user_id && samePersonCandidate(fp(r), fp(o))).map((o) => ({ checkId: o.id, userId: o.user_id, email: emails.get(o.user_id) ?? "Unknown" }));
    const personId = personOf.get(r.id) ?? null;
    return { ...r, email: emails.get(r.user_id) ?? "Unknown", samePerson, personId, personLegalName: personId ? nameOf.get(personId) ?? null : null, idFullName: r.review_details?.idDocument?.fullName ?? null };
  });
}

/** Staff: adopt the verified ID name as the person's legal name, logged. */
export async function useIdNameForCheck(uid: string, checkId: string) {
  await assertDecider(uid);
  const { data: c } = await db().from("account_identity_checks").select("person_id, review_details").eq("id", checkId).maybeSingle();
  const full = String(c?.review_details?.idDocument?.fullName ?? "").trim();
  if (!c?.person_id || !full) throw new Error("This check has no ID name or linked person.");
  const parts = full.split(/\s+/); const last = parts.pop()!; const first = parts.join(" ") || last;
  const { data: p } = await db().from("persons").select("legal_first_name, legal_last_name").eq("id", c.person_id).maybeSingle();
  const from = `${p?.legal_first_name ?? ""} ${p?.legal_last_name ?? ""}`.trim();
  if (from.toLowerCase() === full.toLowerCase()) return { ok: true };
  const { error } = await db().from("persons").update({ legal_first_name: first, legal_last_name: last }).eq("id", c.person_id);
  if (error) throw new Error(error.message);
  await db().from("investor_record_changes").insert({ subject_table: "persons", subject_id: c.person_id, field: "legal_name", old_value: from, new_value: full, source: "identity_document", actor_user_id: uid, manager_visible: false } as any);
  return { ok: true };
}

export async function decideAccountCheck(uid: string, checkId: string, action: "approve" | "decline" | "send_back", note: string | null, scope?: ManagerVerificationScope) {
  const c = await reviewerCheck(uid, checkId, scope);
  const isSuper = !scope && (await roles(uid)).includes("super_admin");
  if (c.user_id === uid && !(isSuper && note?.trim())) throw new Error(isSuper ? "Add a reason to decide your own identity check." : "You can't decide your own identity check.");
  if (scope) {
    const err = managerDecisionNoteError(note);
    if (err) throw new Error(err);
  } else if (action !== "approve" && !note?.trim()) throw new Error("Add a note explaining why.");
  const amlNeedsReview = c.review_details?.aml?.status === "review";
  if (action === "approve" && amlNeedsReview && (c.review_details?.aml?.totalHits ?? 0) > 0 && !note?.trim()) throw new Error("Add a note explaining why the possible watchlist matches were ruled out.");
  if (action === "approve" && amlNeedsReview && (c.review_details?.aml?.hits?.length ?? 0) > 0) {
    const { unclearedHits } = await import("@/lib/aml-match-model");
    const left = unclearedHits(c.review_details.aml.hits, await clearedKeys(checkId));
    if (left.length) throw new Error(`Clear all possible watchlist matches first (${left.length} left).`);
  }
  if (action === "approve" && c.status !== "review") throw new Error("Only checks marked Needs review can be approved by hand.");
  const outside = c.review_details?.outsideReport ?? null;
  if (action === "approve" && outside) {
    const { outsideReportApprovalError } = await import("@/lib/account-kyc-model");
    const err = outsideReportApprovalError({ addedBy: outside.addedBy, deciderId: uid, isSuperAdmin: isSuper, note });
    if (err) throw new Error(err);
  }
  if (c.status === "approved" && action !== "send_back") throw new Error("Already approved.");
  const to = action === "approve" ? "approved" : action === "decline" ? "declined" : "sent_back";
  await db().from("account_identity_checks").update({ status: to, decided_by: uid, decided_at: now(), decision_note: note?.trim() || null, updated_at: now() }).eq("id", checkId);
  await logEvent(c, `${scope ? "manager" : "staff"}_${action}`, c.status, to, uid, note?.trim() || null);
  await emailReviewOutcome(c, to, action === "approve" ? null : note?.trim() || null);
  if (action === "approve") c.person_id = await attachApprovedCheckToPerson(c, uid);
  if (c.session_id && action !== "send_back") {
    const { pushDiditSessionStatus } = await import("@/lib/didit.server");
    await pushDiditSessionStatus(String(c.session_id), action === "approve" ? "Approved" : "Declined", note);
  }
  if (action === "approve" && outside && c.person_id) {
    // Outside verification report: identity only. Screening stays as recorded until it's actually done.
    const { data: person } = await db().from("persons").select("kyc_status, onboarding_state").eq("id", c.person_id).maybeSingle();
    if (person && person.kyc_status !== "approved") {
      const at = now();
      await db().from("persons").update({ kyc_status: "approved", kyc_verified_at: at, identity_verified_at: at, updated_at: at }).eq("id", c.person_id);
      await db().from("person_onboarding_events").insert({
        person_id: c.person_id, from_state: person.onboarding_state ?? null, to_state: person.onboarding_state ?? "kyc_pending",
        actor_kind: "staff", actor_user_id: uid, reason: "Identity approved from an outside verification report",
        detail: { check_id: c.id, report_date: outside.reportDate ?? null, file_name: outside.fileName ?? null },
      });
    }
  }
  if (action === "approve") {
    try {
      const { autoApplyDiditSession, applyApprovedAccountCheck } = await import("@/lib/didit-auto-apply.server");
      if (c.session_id) await autoApplyDiditSession(String(c.session_id));
      await applyApprovedAccountCheck(c.person_id ?? null, c.session_id ? String(c.session_id) : null, uid);
      const { fanOutPersonIdentity } = await import("@/lib/person-identity.server");
      await fanOutPersonIdentity(c.person_id ?? null, c.session_id ? String(c.session_id) : null, uid);
    } catch (e) { console.error("[account-kyc] auto-apply after approval", e instanceof Error ? e.message : String(e)); }
  }
  return { ok: true };
}

/** Short-lived provider image links for a reviewer. Never stored; each view is logged. */
export async function verificationImages(uid: string, checkId: string, scope?: ManagerVerificationScope) {
  const c = await reviewerCheck(uid, checkId, scope);
  if (!c?.session_id) throw new Error("No verification session on this check.");
  const { fetchSessionDecision } = await import("@/lib/kyc-verification.server");
  const { extractImages } = await import("@/lib/kyc-review-model");
  const d = await fetchSessionDecision(String(c.session_id));
  await logEvent(c, "images_viewed", c.status, c.status, uid);
  return extractImages(d);
}

/** Refresh one check's display evidence without changing its provider or Harmonious decision. */
export async function refreshAccountCheckDetails(uid: string, checkId: string, scope?: ManagerVerificationScope) {
  const c = await reviewerCheck(uid, checkId, scope);
  if (!c?.session_id) throw new Error("No verification session on this check.");
  const { fetchSessionDecision } = await import("@/lib/kyc-verification.server");
  const decision = await fetchSessionDecision(String(c.session_id));
  if (!isSessionDecisionFor(c, decision)) throw new Error("The verification session could not be matched.");
  const { normalizeDiditDecision } = await import("@/lib/kyc-verification");
  const { buildReviewDetails } = await import("@/lib/kyc-review-model");
  const n = normalizeDiditDecision(decision);
  const reviewDetails = buildReviewDetails(decision);
  if (!reviewDetails) throw new Error("No verification details are available yet.");
  const { error } = await db().from("account_identity_checks").update({
    review_details: reviewDetails,
    decision_summary: decisionSummary(n),
    warnings: n.warnings.slice(0, 20),
  }).eq("id", checkId);
  if (error) throw new Error("Couldn't save the refreshed verification details.");
  return { ok: true };
}

/** Refresh stored review details for every check with a session (read-only from the provider). */
export async function backfillReviewDetails(uid: string) {
  await assertDecider(uid);
  const { fetchSessionDecision } = await import("@/lib/kyc-verification.server");
  const { buildReviewDetails } = await import("@/lib/kyc-review-model");
  let n = 0;
  for (const t of ["account_identity_checks", "kyc_verifications"]) {
    const { data } = await db().from(t).select("id, session_id").not("session_id", "is", null).limit(500);
    for (const r of (data ?? []) as any[]) {
      const rd = buildReviewDetails(await fetchSessionDecision(String(r.session_id)));
      if (rd) { await db().from(t).update({ review_details: rd }).eq("id", r.id); n++; }
    }
  }
  return { refreshed: n };
}

/** One email to the person when their identity review is decided. Never blocks the decision. */
async function emailReviewOutcome(c: any, to: string, note: string | null) {
  if (!["approved", "declined", "sent_back", "expired"].includes(to)) return;
  try {
    const { data: u } = await db().auth.admin.getUserById(c.user_id);
    const email = u?.user?.email;
    if (!email) return;
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    await sendTemplateEmail("identity-review-decided", email, {
      templateData: { outcome: to === "approved" ? "approved" : "action_needed", note: to === "declined" || to === "sent_back" ? note : null, portalUrl: "https://app.harmonious.co/" },
      idempotencyKey: `identity-review-${c.id}-${to}`,
    });
  } catch (e) { console.error("[account-kyc] review outcome email", e instanceof Error ? e.message : String(e)); }
}

async function clearedKeys(checkId: string): Promise<string[]> {
  const { data } = await db().from("account_aml_match_clearances").select("hit_key").eq("check_id", checkId);
  return ((data ?? []) as any[]).map((r) => String(r.hit_key));
}

/** Side-by-side view: the verified person's details next to each possible match, with recorded clearances. */
export async function amlMatchReview(uid: string, checkId: string, scope?: ManagerVerificationScope) {
  const c = await reviewerCheck(uid, checkId, scope);
  const { compareHit, hitKey } = await import("@/lib/aml-match-model");
  const id = c.review_details?.idDocument ?? {};
  const person = { fullName: id.fullName ?? null, dateOfBirth: id.dateOfBirth ?? null, country: id.country ?? null };
  const { data: cl } = await db().from("account_aml_match_clearances").select("hit_key, reason, cleared_by, created_at").eq("check_id", checkId);
  const byKey = new Map(((cl ?? []) as any[]).map((r) => [r.hit_key, r]));
  const hits = ((c.review_details?.aml?.hits ?? []) as any[]).map((h) => ({ ...h, id: h.id ?? null, comparison: compareHit(person, h), clearance: byKey.get(hitKey(h)) ?? null }));
  return { checkId: c.id, status: c.status, isOwn: c.user_id === uid, person, totalHits: c.review_details?.aml?.totalHits ?? hits.length, hits };
}

/** Record that each chosen match is not this person. Permanent; needs a reason; never your own check. */
export async function clearAmlMatches(uid: string, checkId: string, keys: string[], reason: string, scope?: ManagerVerificationScope) {
  const r = reason.trim();
  if (r.length < 5) throw new Error("Add a reason explaining why these matches aren't this person.");
  const c = await reviewerCheck(uid, checkId, scope);
  if (c.status !== "review") throw new Error("Only checks marked Needs review can have matches cleared.");
  if (c.user_id === uid && (scope || !(await roles(uid)).includes("super_admin"))) throw new Error("You can't clear matches on your own identity check.");
  const { hitKey } = await import("@/lib/aml-match-model");
  const hits = new Map(((c.review_details?.aml?.hits ?? []) as any[]).map((h) => [hitKey(h), h]));
  const valid = [...new Set(keys)].filter((k) => hits.has(k));
  if (!valid.length) throw new Error("Choose at least one match to clear.");
  const done = new Set(await clearedKeys(checkId));
  const rows = valid.filter((k) => !done.has(k)).map((k) => ({ check_id: checkId, hit_key: k, hit_caption: hits.get(k)?.caption ?? null, reason: r, cleared_by: uid }));
  if (rows.length) {
    const ins = await db().from("account_aml_match_clearances").insert(rows);
    if (ins.error) throw new Error("Couldn't save the clearances. Please try again.");
    await logEvent(c, "aml_matches_cleared", c.status, c.status, uid, `${rows.length} match(es): ${r}`);
  }
  return { cleared: rows.length };
}


const OUTSIDE_BUCKET = "government-ids";

/** Staff: file a completed identity verification report from another provider as a check that needs review. */
export async function addOutsideIdentityReport(uid: string, input: { email: string; fileName: string; contentType: string; contentBase64: string; reportDate: string; note: string }) {
  await assertDecider(uid);
  const email = input.email.trim().toLowerCase();
  const { data: prof } = await db().from("profiles").select("user_id").ilike("email", email).limit(2);
  const matches = ((prof ?? []) as any[]).filter((p) => p.user_id);
  if (matches.length !== 1) throw new Error(matches.length ? "More than one account uses that email." : "No account uses that email yet. Ask them to create their login first.");
  const target = String(matches[0].user_id);
  if (target === uid) throw new Error("You can't add a verification report for your own account.");
  const prior = await latest(target);
  if (prior?.status === "approved") throw new Error("This account's identity is already approved.");
  if (prior?.status === "review") throw new Error("This account already has a check waiting for review. Decide that one first.");
  const bytes = Uint8Array.from(atob(input.contentBase64), (ch) => ch.charCodeAt(0));
  if (bytes.byteLength > 15 * 1024 * 1024) throw new Error("The report must be 15 MB or smaller.");
  const safe = input.fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "report.pdf";
  const path = `outside-reports/${target}/${crypto.randomUUID()}-${safe}`;
  const up = await db().storage.from(OUTSIDE_BUCKET).upload(path, bytes, { contentType: input.contentType || "application/pdf", upsert: false });
  if (up.error) throw new Error("Couldn't save the report. Please try again.");
  const { personForUser } = await import("@/lib/kyc-verification.server");
  const person = await personForUser(target);
  const at = now();
  const outsideReport = { path, fileName: input.fileName, reportDate: input.reportDate, addedBy: uid, addedAt: at, note: input.note.trim() };
  const ins = await db().from("account_identity_checks").insert({
    user_id: target, person_id: person?.["id"] ?? null, provider: "outside_report", vendor_data: `outside:${crypto.randomUUID()}`,
    status: "review", review_details: { outsideReport }, decision_summary: {}, warnings: [],
  }).select("*").single();
  if (ins.error) throw new Error("Couldn't record the report.");
  await logEvent(ins.data, "outside_report_added", null, "review", uid, input.note.trim());
  return { checkId: String(ins.data.id) };
}

/** Staff: short-lived link to an outside verification report. Each view is logged. */
export async function outsideReportLink(uid: string, checkId: string, scope?: ManagerVerificationScope) {
  const c = await reviewerCheck(uid, checkId, scope);
  const path = c?.review_details?.outsideReport?.path;
  if (!path) throw new Error("No outside report on this check.");
  const { data, error } = await db().storage.from(OUTSIDE_BUCKET).createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new Error("Couldn't open the report.");
  await logEvent(c, "outside_report_viewed", c.status, c.status, uid);
  return { url: String(data.signedUrl) };
}
