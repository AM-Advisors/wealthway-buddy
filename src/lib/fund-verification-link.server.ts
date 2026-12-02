import { isEntityProfile } from "@/lib/profile-kind";
/**
 * Fund verification link: staff-only view of identity-check sessions started
 * from a fund's own verification link (offerings.didit_workflow_id), compared
 * with the fund's investor records so nobody who finished the check is missed.
 * Reads stored provider notices; adds investors only through createInvestor +
 * syncProviderSession; staff "not an investor" decisions are append-only.
 */
import {
  canAddFromLink, classifyLinkSession, countLinkStates, matchFundPerson, needsFollowUp, planAutoLinks, sessionStatus,
  type FundPerson, type LinkSessionEvent, type LinkSessionState,
} from "@/lib/fund-verification-link-model";

const db = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const DISMISS_PREFIX = "fund_link:";
const dismissRef = (offeringId: string, sessionId: string) => `${DISMISS_PREFIX}${offeringId}:${sessionId}`;

async function isStaff(userId: string) {
  try { await (await import("@/lib/investor-onboarding.server")).assertStaff(userId); return true; } catch { return false; }
}

export function detailsFrom(decision: any) {
  const id = (Array.isArray(decision?.id_verifications) ? decision.id_verifications[0] : decision?.id_verification) ?? {};
  return {
    firstName: s(id?.first_name), lastName: s(id?.last_name),
    fullName: s(id?.full_name) ?? ([s(id?.first_name), s(id?.last_name)].filter(Boolean).join(" ") || null),
    email: (s(decision?.email?.email) ?? emailFromChecks(decision))?.toLowerCase() ?? null,
  };
}

/** Email confirmed in the check itself or typed in its questionnaire, when the top-level field is empty. */
function emailFromChecks(decision: any): string | null {
  const ev = Array.isArray(decision?.email_verifications) ? decision.email_verifications : [];
  for (const e of ev) if (String(e?.status ?? "").toLowerCase() === "approved" && s(e?.email)) return s(e.email);
  for (const q of Array.isArray(decision?.questionnaire_responses) ? decision.questionnaire_responses : [])
    for (const sec of Array.isArray(q?.sections) ? q.sections : [])
      for (const it of Array.isArray(sec?.items) ? sec.items : [])
        if (it?.element_type === "EMAIL" && s(it?.answer?.value)) return s(it.answer.value);
  return null;
}

export async function workflowFor(offeringId: string) {
  const { data } = await (await db()).from("offerings").select("id, name, didit_workflow_id").eq("id", offeringId).maybeSingle();
  return { name: (data?.name as string | undefined) ?? null, workflowId: s(data?.didit_workflow_id) };
}

export async function loadSessions(offeringId: string, workflowId: string) {
  const d = await db();
  const [{ data: evs, error }, { data: dec }] = await Promise.all([
    d.from("didit_webhook_events").select("session_id, status, received_at, decision:payload->decision").eq("payload->>workflow_id", workflowId).not("session_id", "is", null).limit(5000),
    d.from("source_reconciliation_decisions").select("source_ref, decision, created_at").eq("source", "didit").like("source_ref", `${DISMISS_PREFIX}${offeringId}:%`).order("created_at"),
  ]);
  if (error) throw new Error(error.message);
  const by = new Map<string, { events: LinkSessionEvent[]; decision: any }>();
  for (const e of (evs ?? []) as any[]) {
    const r = by.get(e.session_id) ?? { events: [], decision: null };
    r.events.push({ sessionId: e.session_id, status: e.status, receivedAt: e.received_at });
    if (e.decision && (!r.decision || e.received_at > (r as any).decisionAt)) { r.decision = e.decision; (r as any).decisionAt = e.received_at; }
    by.set(e.session_id, r);
  }
  const dismissed = new Set<string>();
  for (const x of (dec ?? []) as any[]) {
    const sid = String(x.source_ref).slice(`${DISMISS_PREFIX}${offeringId}:`.length);
    if (x.decision === "reject_match") dismissed.add(sid); else if (x.decision === "mark_unresolved") dismissed.delete(sid);
  }
  const ids = [...by.keys()];
  const [{ data: onb }, { data: reqs }] = ids.length ? await Promise.all([
    d.from("investor_onboardings").select("id, person_id, questionnaire_didit_session_id").eq("offering_id", offeringId).is("removed_at", null).in("questionnaire_didit_session_id", ids),
    d.from("person_kyc_requests").select("person_id, session_id").in("session_id", ids),
  ]) : [{ data: [] }, { data: [] }];
  // No foreign key from investor_onboardings.person_id, so persons are loaded separately.
  const { data: fundPeople } = await d.from("investor_onboardings").select("id, person_id, questionnaire_didit_session_id").eq("offering_id", offeringId).is("removed_at", null).limit(2000);
  const pids = [...new Set(((fundPeople ?? []) as any[]).map((o) => o.person_id).filter(Boolean))];
  const { data: ppl } = pids.length ? await d.from("persons").select("id, email, legal_first_name, legal_last_name").in("id", pids) : { data: [] };
  const personById = new Map(((ppl ?? []) as any[]).map((p) => [p.id, p]));
  const onFundPerson = new Map<string, string>();
  const people: FundPerson[] = [];
  const withCheck = new Set<string>();
  for (const o of (fundPeople ?? []) as any[]) {
    if (o.questionnaire_didit_session_id) withCheck.add(o.id);
    if (o.person_id) onFundPerson.set(o.person_id, o.id);
    const p: any = personById.get(o.person_id);
    if (!p) continue;
    const em = s(p?.email)?.toLowerCase() ?? null;
    people.push({ onboardingId: o.id, email: em, firstName: s(p.legal_first_name), lastName: s(p.legal_last_name), name: [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || em || "Investor" });
  }
  const linked = new Map<string, string>();
  for (const o of (onb ?? []) as any[]) linked.set(o.questionnaire_didit_session_id, o.id);
  for (const r of (reqs ?? []) as any[]) { const ob = onFundPerson.get(r.person_id); if (ob && !linked.has(r.session_id)) linked.set(r.session_id, ob); }
  // Portal applications on this fund that recorded the session count as on the fund too.
  const { data: kv } = ids.length ? await d.from("kyc_verifications").select("session_id, application_id").in("session_id", ids).not("application_id", "is", null) : { data: [] };
  const appIds = [...new Set(((kv ?? []) as any[]).map((r) => r.application_id))];
  const { data: apps } = appIds.length ? await d.from("investor_applications").select("id").eq("offering_id", offeringId).in("id", appIds) : { data: [] };
  const onFundApp = new Set(((apps ?? []) as any[]).map((a) => a.id));
  const { data: appOnb } = onFundApp.size ? await d.from("investor_onboardings").select("id, application_id").eq("offering_id", offeringId).is("removed_at", null).in("application_id", [...onFundApp]) : { data: [] };
  const onbByApp = new Map(((appOnb ?? []) as any[]).map((o) => [o.application_id, o.id]));
  for (const r of (kv ?? []) as any[]) if (onFundApp.has(r.application_id) && !linked.has(r.session_id)) linked.set(r.session_id, onbByApp.get(r.application_id) ?? "");
  return { by, dismissed, linked, people, withCheck };
}

export async function fundLinkSessions(userId: string, offeringId: string) {
  if (!(await isStaff(userId))) return { staff: false as const };
  const f = await workflowFor(offeringId);
  if (!f.workflowId) return { staff: true as const, connected: false as const, fundName: f.name };
  const { by, dismissed, linked, people } = await loadSessions(offeringId, f.workflowId);
  const now = new Date();
  const rows = [...by.entries()].map(([sessionId, r]) => {
    const state: LinkSessionState = classifyLinkSession({ sessionId, events: r.events, onFund: linked.has(sessionId), dismissed: dismissed.has(sessionId) }, now);
    const det = detailsFrom(r.decision);
    const last = r.events.reduce((m, e) => (e.receivedAt > m ? e.receivedAt : m), "");
    return { sessionId, ref: `••••${sessionId.slice(-6)}`, status: sessionStatus(r.events), state, lastActivity: last, ...det,
      onboardingId: linked.get(sessionId) || null, possibleMatch: linked.has(sessionId) ? null : (() => { const m = matchFundPerson(det, people); return m ? { onboardingId: m.onboardingId, name: m.name } : null; })() };
  });
  // Unfinished sessions don't carry names in the notice; read up to 10 open ones from the provider.
  const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
  for (const r of rows.filter((x) => x.state === "in_progress" && !x.fullName).slice(0, 10)) {
    try { Object.assign(r, Object.fromEntries(Object.entries(detailsFrom(await fetchDiditSessionDecision(r.sessionId))).filter(([, v]) => v))); } catch { /* name stays unknown */ }
  }
  rows.sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : -1));
  return { staff: true as const, connected: true as const, fundName: f.name, counts: countLinkStates(rows.map((r) => r.state)), rows };
}

/**
 * Add someone who used the fund's link as a new investor, then apply their check.
 * Finished checks and started checks that already carry a first and last name qualify.
 * `personId` reuses an existing person (for example someone earlier removed from the
 * fund) only when their recorded name matches the check's name.
 */
export async function addLinkSessionInvestor(userId: string, input: { offeringId: string; sessionId: string; profileType: "individual" | "trust" | "entity"; legalName?: string | null | undefined; personId?: string | null | undefined }) {
  const { assertStaff } = await import("@/lib/investor-onboarding.server");
  await assertStaff(userId);
  const f = await workflowFor(input.offeringId);
  if (!f.workflowId) throw new Error("This fund has no verification link connected.");
  const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
  const decision: any = await fetchDiditSessionDecision(input.sessionId);
  if (!decision) throw new Error("That verification session couldn't be read.");
  if (s(decision.workflow_id) !== f.workflowId) throw new Error("That session didn't come from this fund's verification link.");
  const det = detailsFrom(decision);
  if (!canAddFromLink(decision.status, Boolean(det.firstName && det.lastName))) throw new Error("This person hasn't given their name in the identity check yet.");
  const { linked } = await loadSessions(input.offeringId, f.workflowId);
  if (linked.has(input.sessionId)) throw new Error("This person is already on the fund.");
  if (!det.firstName || !det.lastName) throw new Error("The check has no first and last name, so add this person with Add investor instead.");
  if (isEntityProfile(input.profileType) && !s(input.legalName)) throw new Error("Enter the trust or company's legal name.");
  const d = await db();
  if (input.personId) {
    const { data: p } = await d.from("persons").select("id, legal_first_name, legal_last_name").eq("id", input.personId).maybeSingle();
    if (!p || !sameName(p, det)) throw new Error("That existing person's name doesn't match the identity check.");
    const { data: active } = await d.from("investor_onboardings").select("id").eq("offering_id", input.offeringId).eq("person_id", input.personId).is("removed_at", null).limit(1);
    if ((active ?? []).length) throw new Error("This person is already on the fund.");
  }
  const { createInvestor } = await import("@/lib/investor-record.server");
  const created = await createInvestor(userId, {
    offeringId: input.offeringId,
    ...(input.personId ? { personId: input.personId } : {}),
    person: { firstName: det.firstName, lastName: det.lastName, ...(det.email ? { email: det.email } : {}) },
    profile: { type: input.profileType, legalName: input.profileType === "individual" ? null : s(input.legalName) },
    investment: { amountCents: null },
    source: "provider",
    allowMissingEmail: !det.email,
  });
  // The record was created from this very check, so the session is theirs; link it, then apply it.
  await d.from("investor_onboardings").update({ questionnaire_didit_session_id: input.sessionId }).eq("id", created.onboardingId).is("questionnaire_didit_session_id", null);
  const { syncProviderSession } = await import("@/lib/prior-verification.server");
  const applied = await syncProviderSession(userId, created.onboardingId).catch((e: any) => ({ applied: false, kyc: null, aml: null, error: String(e?.message ?? e) }));
  if (applied.applied) await closeFollowUp(input.offeringId, input.sessionId);
  return { onboardingId: created.onboardingId, applied: applied.applied, kyc: applied.kyc, aml: applied.aml };
}

/**
 * Link a finished link session to the investor already on the fund (same email or name),
 * then apply it. Never creates a record; refuses when the record already holds another check.
 */
export async function linkLinkSessionToInvestor(userId: string, input: { offeringId: string; sessionId: string; onboardingId: string }) {
  const { assertStaff } = await import("@/lib/investor-onboarding.server");
  await assertStaff(userId);
  const f = await workflowFor(input.offeringId);
  if (!f.workflowId) throw new Error("This fund has no verification link connected.");
  const { fetchDiditSessionDecision } = await import("@/lib/didit.server");
  const decision: any = await fetchDiditSessionDecision(input.sessionId);
  if (!decision) throw new Error("That verification session couldn't be read.");
  if (s(decision.workflow_id) !== f.workflowId) throw new Error("That session didn't come from this fund's verification link.");
  if (!needsFollowUp(decision.status)) throw new Error("This identity check isn't finished yet.");
  const { linked, people } = await loadSessions(input.offeringId, f.workflowId);
  if (linked.has(input.sessionId)) throw new Error("This check is already linked to an investor on the fund.");
  const match = matchFundPerson(detailsFrom(decision), people);
  if (!match || match.onboardingId !== input.onboardingId) throw new Error("That investor's email or name doesn't match this identity check.");
  const d = await db();
  const { data: upd, error } = await d.from("investor_onboardings").update({ questionnaire_didit_session_id: input.sessionId })
    .eq("id", input.onboardingId).eq("offering_id", input.offeringId).is("removed_at", null).is("questionnaire_didit_session_id", null).select("id");
  if (error) throw new Error(error.message);
  if (!(upd ?? []).length) throw new Error("That investor's record already has a different identity check. Open their record to review it.");
  const { syncProviderSession } = await import("@/lib/prior-verification.server");
  const applied = await syncProviderSession(userId, input.onboardingId).catch((e: any) => ({ applied: false, kyc: null, aml: null, error: String(e?.message ?? e) }));
  if (applied.applied) await closeFollowUp(input.offeringId, input.sessionId);
  return { onboardingId: input.onboardingId, applied: Boolean(applied.applied) };
}

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
function sameName(p: { legal_first_name?: string | null; legal_last_name?: string | null }, det: { firstName: string | null; lastName: string | null }) {
  const first = norm(p.legal_first_name), last = norm(p.legal_last_name);
  return !!first && !!last && norm(det.lastName) === last && norm(det.firstName).startsWith(first);
}

/** Staff decision that a finished session is not an investor of this fund (append-only, reversible). */
export async function setLinkSessionDismissed(userId: string, input: { offeringId: string; sessionId: string; dismissed: boolean; reason: string }) {
  const { assertStaff } = await import("@/lib/investor-onboarding.server");
  await assertStaff(userId);
  const reason = input.reason.trim();
  if (reason.length < 3) throw new Error("Add a short reason.");
  const { error } = await (await db()).from("source_reconciliation_decisions").insert({
    source: "didit", source_ref: dismissRef(input.offeringId, input.sessionId), decision: input.dismissed ? "reject_match" : "mark_unresolved",
    reason, actor_user_id: userId,
  });
  if (error) throw new Error(error.message);
  if (input.dismissed) await closeFollowUp(input.offeringId, input.sessionId);
  return { ok: true };
}

const taskRef = (sessionId: string) => `verification_link:${sessionId}`;

async function closeFollowUp(offeringId: string, sessionId: string) {
  await (await db()).from("staff_tasks").update({ status: "done" }).eq("offering_id", offeringId).eq("source_ref", taskRef(sessionId)).in("status", ["open", "in_progress", "blocked"]);
}

/**
 * Webhook hook: a finished session from a fund's link that nobody on the fund
 * holds opens one Operations task on that fund (deduplicated by session).
 */
export async function noteFundLinkSession(input: { workflowId: string | null; sessionId: string | null; status: string | null }) {
  if (!input.workflowId || !input.sessionId || !needsFollowUp(input.status)) return { opened: 0 };
  const d = await db();
  const { data: funds } = await d.from("offerings").select("id, name, client_id").eq("didit_workflow_id", input.workflowId);
  let opened = 0;
  for (const f of (funds ?? []) as any[]) {
    const { linked, dismissed } = await loadSessions(f.id, input.workflowId);
    if (linked.has(input.sessionId) || dismissed.has(input.sessionId)) continue;
    // Someone already on the fund with the same email or name: link it instead of opening a task.
    if ((await autoLinkFundSessions(f.id, { onlySessionId: input.sessionId })).linked > 0) continue;
    const { data: existing } = await d.from("staff_tasks").select("id").eq("offering_id", f.id).eq("source_ref", taskRef(input.sessionId)).limit(1);
    if ((existing ?? []).length) continue;
    const { error } = await d.from("staff_tasks").insert({
      title: `Verification link: someone finished the identity check but isn't on ${f.name} yet`.slice(0, 300),
      description: `A person completed the identity check from this fund's verification link (session ••••${input.sessionId.slice(-6)}, ${input.status}). Open the fund's Investors tab, section "From the fund's verification link", to add them or mark them as not an investor.`,
      status: "open", priority: "normal", team: "operations", source: "workflow", source_ref: taskRef(input.sessionId),
      offering_id: f.id, client_id: f.client_id ?? null, responsible_party_type: "HARMONIOUS", responsibility_status: "HARMONIOUS_HANDLING", client_visibility: false,
    });
    if (!error) opened += 1; else console.error("[fund-link] task", error.message);
    if (!error) {
      // #operations alert, once per session and fund; carries no name or ID details.
      const { notifySubmission } = await import("@/lib/ops-slack-notify.server");
      await notifySubmission({
        kind: "fund_link_unlinked_verification", once: true, automatic: true,
        ref: `${f.id}:${input.sessionId}`, offeringId: f.id, clientId: f.client_id ?? null,
        title: `Someone completed this fund's verification link but isn't on the fund yet (session ••••${input.sessionId.slice(-6)})`,
        path: `/ops/fund/${f.id}?tab=investors`,
      });
    }
  }
  return { opened };
}

/**
 * Automatic linking without staff action: attach finished link sessions to investors
 * already on the fund when planAutoLinks finds an unambiguous pair. Runs after an
 * investor is added (manually or by invitation) and when a provider notice arrives.
 * Guarded update (empty slot only), applies the check, closes the follow-up, logs an event.
 * Never throws; ambiguous cases stay on the staff card.
 */
export async function autoLinkFundSessions(offeringId: string, opts: { onlyOnboardingId?: string; onlySessionId?: string; actorUserId?: string | null } = {}) {
  try {
    const f = await workflowFor(offeringId);
    if (!f.workflowId) return { linked: 0 };
    const { by, dismissed, linked, people, withCheck } = await loadSessions(offeringId, f.workflowId);
    const sessions = [...by.entries()].map(([sessionId, r]) => ({ sessionId, status: sessionStatus(r.events), linked: linked.has(sessionId), dismissed: dismissed.has(sessionId), details: detailsFrom(r.decision) }));
    const plan = planAutoLinks(sessions, people, withCheck, opts);
    const d = await db();
    let count = 0;
    for (const p of plan) {
      const { data: upd } = await d.from("investor_onboardings").update({ questionnaire_didit_session_id: p.sessionId })
        .eq("id", p.onboardingId).eq("offering_id", offeringId).is("removed_at", null).is("questionnaire_didit_session_id", null).select("id");
      if (!(upd ?? []).length) continue;
      count += 1;
      const { autoApplyDiditForOnboarding } = await import("@/lib/didit-auto-apply.server");
      const applied = await autoApplyDiditForOnboarding(p.onboardingId, opts.actorUserId ?? null)
        .catch(() => ({ applied: false }));
      if (applied.applied) await closeFollowUp(offeringId, p.sessionId);
      await d.from("investor_onboarding_events").insert({ onboarding_id: p.onboardingId, offering_id: offeringId, event: "verification_link_auto_linked", actor_user_id: opts.actorUserId ?? null, actor_role: "system", detail: { session_ref: `••••${p.sessionId.slice(-6)}` } })
        .then(({ error }: any) => { if (error) console.error("[fund-link] event", error.message); });
    }
    return { linked: count };
  } catch (e: any) {
    console.error("[fund-link] auto link", e?.message ?? e);
    return { linked: 0 };
  }
}
