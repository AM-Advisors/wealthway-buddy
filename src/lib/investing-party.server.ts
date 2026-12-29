/**
 * Who is investing: couples, trusts and investor type confirmation.
 * Authority: Harmonious staff, that exact fund's managers, and the investor on their own investment
 * (the investor may only answer their own couple and trust questions, before signing).
 * Every change is one investor at a time, logged in investor_record_changes, and never touches
 * signed papers, identity results, bank details or money. The couple consent is append-only.
 */
import { assertOnboardingAccess, investorDeskActor, reconcileAfter } from "@/lib/investor-onboarding.server";
import {
  COMPANY_KINDS, CONSENT_VERSION, SUGGESTED_LABEL, TRUST_PATH_LABEL, consentText, effectiveCoupleMode, startChoiceFor, trustItems, trustNextQuestion, trustPath, typeReview,
  type CoupleChoice,
} from "@/lib/investing-party-model";
import { usStateCode } from "@/lib/entity-check-model";

async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }
function fail(m: string): never { throw new Error(m); }
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const personName = (p: any) => [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || text(p?.preferred_name) || text(p?.email) || "The other person";
const CONFIRMABLE = new Set(["individual", "joint", "trust", "ira", ...COMPANY_KINDS.map((k) => k.key)]);
const DAY = 24 * 3_600_000;

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function profileFor(d: any, row: any) {
  if (!row.investment_profile_id) return null;
  const { data } = await d.from("investment_profiles")
    .select("id, profile_type, legal_name, display_label, status, tax_id_type, tax_id_last4, details, person_id, couple_mode, responsible_person_id, trust_registered, type_confirmed_at, needs_type_confirmation")
    .eq("id", row.investment_profile_id).maybeSingle();
  return data ?? null;
}

async function jointOwners(d: any, profileId: string) {
  const { data } = await d.from("investment_profile_relationships")
    .select("id, role, status, persons:person_id(id, legal_first_name, legal_last_name, preferred_name, email, kyc_status, merged_into_person_id)")
    .eq("profile_id", profileId).eq("role", "joint_owner").neq("status", "removed");
  return ((data ?? []) as any[]).filter((r) => r.persons && !r.persons.merged_into_person_id);
}

async function latestConsent(d: any, profileId: string) {
  const { data } = await d.from("joint_account_consents").select("id, consenting_person_id, sent_to, last_sent_at, expires_at, signed_at, typed_name, withdrawn_at")
    .eq("profile_id", profileId).order("created_at", { ascending: false }).limit(1);
  return ((data ?? []) as any[])[0] ?? null;
}

async function signingStarted(row: any) {
  const d = await db();
  const { data: full } = await d.from("investor_onboardings").select("*").eq("id", row.id).maybeSingle();
  const { investorEditWindow } = await import("@/lib/manager-edit-window.server");
  return !(await investorEditWindow(full, { allowAfterFunding: true }));
}

async function logChanges(d: any, row: any, profile: any, patch: Record<string, unknown>, userId: string, role: string) {
  const rows = Object.entries(patch).filter(([f, v]) => (profile as any)[f] !== v && f !== "type_confirmed_by" && f !== "details").map(([f, v]) => ({
    offering_id: row.offering_id, onboarding_id: row.id, subject_table: "investment_profiles", subject_id: profile.id, field: f,
    old_value: (profile as any)[f] ?? null, new_value: v, source: role === "staff" ? "harmonious" : role === "manager" ? "fund_manager" : "investor",
    actor_user_id: userId, manager_visible: true,
  }));
  if (rows.length) await d.from("investor_record_changes").insert(rows);
}

/** What this investment's "Who is investing?" section shows. */
export async function investingPartyCard(userId: string, onboardingId: string) {
  const a = await assertOnboardingAccess(userId, onboardingId);
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile) return { hasProfile: false as const };
  const type = String(profile.profile_type);
  const review = typeReview({ profileType: type, legalName: profile.legal_name ?? profile.display_label, taxIdType: profile.tax_id_type, trustRegistered: profile.trust_registered, typeConfirmedAt: profile.type_confirmed_at, flagged: profile.needs_type_confirmation });
  const reviewer = a.role !== "investor";
  const started = await signingStarted(a.row);
  let couple: null | { mode: "both" | "one_acts"; others: { name: string; email: string | null; verified: boolean }[]; consent: { status: "none" | "sent" | "signed" | "withdrawn" | "expired"; sentTo: string | null; signedAt: string | null; canSendAgain: boolean }; canAddOther: boolean } = null;
  if (type === "joint") {
    const others = await jointOwners(d, profile.id);
    const c = await latestConsent(d, profile.id);
    const status = !c ? "none" : c.withdrawn_at ? "withdrawn" : c.signed_at ? "signed" : Date.parse(c.expires_at) < Date.now() ? "expired" : "sent";
    couple = {
      mode: effectiveCoupleMode(type, profile.couple_mode) ?? "both",
      others: others.map((o) => ({ name: personName(o.persons), email: text(o.persons.email), verified: String(o.persons.kyc_status) === "approved" })),
      consent: { status, sentTo: text(c?.sent_to), signedAt: text(c?.signed_at), canSendAgain: !c?.last_sent_at || Date.now() - Date.parse(c.last_sent_at) >= DAY },
      // An investor can always add the missing second person on a couple's investment, even when papers are already on file.
      canAddOther: profile.status !== "locked" && (reviewer || !started || others.length === 0),
    };
  }
  const path = type === "trust" ? trustPath(profile.tax_id_type, profile.trust_registered) : null;
  return {
    hasProfile: true as const, role: a.role, profileType: type, startChoice: startChoiceFor(type), name: text(profile.legal_name) ?? text(profile.display_label),
    // The investor answers their own couple and trust questions until signing starts; reviewers may correct them afterwards.
    canAnswer: reviewer || !started, canConfirmType: reviewer && profile.status !== "locked", signingStarted: started,
    couple,
    trust: path ? { path, label: TRUST_PATH_LABEL[path], next: trustNextQuestion(path), items: trustItems(path), taxNumberOnFile: Boolean(text(profile.tax_id_last4)), state: usStateCode(text(profile.details?.jurisdiction)), registrationNumber: text(profile.details?.registration_number) } : null,
    review: reviewer ? { reasons: review.reasons, suggested: review.suggested, suggestedLabel: SUGGESTED_LABEL[review.suggested], confirmedAt: text(profile.type_confirmed_at) } : null,
  };
}

/** A couple chooses how they invest: both, one acts for both, or one person only. */
export async function saveCoupleChoice(userId: string, input: { onboardingId: string; choice: CoupleChoice }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile) fail("Choose who is investing first.");
  if (!["joint", "individual"].includes(String(profile.profile_type))) fail("This choice is for investments held by a couple.");
  if (profile.status === "locked") fail("This investing record is locked.");
  if (a.role === "investor" && await signingStarted(a.row)) fail("Signing has started, so this can no longer be changed here. Ask the fund or Harmonious.");
  const others = await jointOwners(d, profile.id);
  const nextType = input.choice === "individual" ? "individual" : "joint";
  const patch: Record<string, unknown> = input.choice === "individual"
    ? { profile_type: "individual", couple_mode: null, responsible_person_id: null }
    : { profile_type: "joint", couple_mode: input.choice, responsible_person_id: input.choice === "one_acts" ? (a.row.person_id ?? profile.person_id ?? null) : null };
  if (String(profile.profile_type) !== nextType) {
    patch["type_confirmed_at"] = new Date().toISOString();
    patch["type_confirmed_by"] = userId;
    patch["needs_type_confirmation"] = false;
  }
  if (input.choice === "individual" && others.length) {
    // The other person leaves the investment; the relationship row and its history are kept.
    await d.from("investment_profile_relationships").update({ status: "removed" }).in("id", others.map((o) => o.id));
  }
  const { error } = await d.from("investment_profiles").update(patch).eq("id", profile.id);
  if (error) fail("That choice could not be saved. Please try again.");
  await logChanges(d, a.row, profile, patch, userId, a.role);
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "couple_choice_saved", actor_user_id: userId, detail: { choice: input.choice, removed_other: input.choice === "individual" ? others.length : 0 } });
  await reconcileAfter([a.row.id], { actorUserId: userId, trigger: "couple_choice_saved" });
  return { ok: true, choice: input.choice };
}

/** Adds the other person on a couple's investment and, when both verify, emails them an identity check. */
export async function addJointOwner(userId: string, input: { onboardingId: string; firstName: string; lastName: string; email: string }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile || String(profile.profile_type) !== "joint") fail("This is only for investments held by a couple.");
  if (profile.status === "locked") fail("This investing record is locked.");
  const others = await jointOwners(d, profile.id);
  if (a.role === "investor" && others.length > 0 && await signingStarted(a.row)) {
    fail("Signing has started, so ask the fund or Harmonious to add another person.");
  }
  const email = input.email.trim().toLowerCase();
  if (others.some((o) => text(o.persons?.email)?.toLowerCase() === email)) fail("That person is already listed on this investment.");
  const primaryId = a.row.person_id ?? profile.person_id ?? null;
  if (primaryId) {
    const { data: primary } = await d.from("persons").select("email").eq("id", primaryId).maybeSingle();
    if (text(primary?.email)?.toLowerCase() === email) fail("Enter the other person's email, not your own.");
  }
  const { addRelatedPerson } = await import("@/lib/related-person.server");
  const res = await addRelatedPerson({
    profileId: String(profile.id), offeringId: String(a.row.offering_id), firstName: input.firstName.trim(), lastName: input.lastName.trim(),
    email, role: "joint_owner", actorUserId: userId, entrySource: a.role === "investor" ? "investor" : "staff", verificationStatus: "not_started",
  });
  const mode = effectiveCoupleMode("joint", profile.couple_mode) ?? "both";
  let emailed = false;
  if (mode === "both") {
    try {
      const [{ data: rel }, { data: fund }] = await Promise.all([
        d.from("investment_profile_relationships").select("person_id").eq("id", res.relationshipId).maybeSingle(),
        d.from("offerings").select("name").eq("id", a.row.offering_id).maybeSingle(),
      ]);
      const { data: person } = rel?.person_id ? await d.from("persons").select("*").eq("id", rel.person_id).maybeSingle() : { data: null };
      if (person) {
        const { sendPersonKycLink } = await import("@/lib/person-kyc-link.server");
        const sent = await sendPersonKycLink(person, userId, {
          relatedTo: { companyName: text(profile.legal_name) ?? text(profile.display_label) ?? "your joint investment", fundName: text(fund?.name), roleLabel: "a joint owner" },
        });
        emailed = sent.emailed;
      }
    } catch (e) { console.error("[investing-party] joint owner identity check not sent", e instanceof Error ? e.message : "error"); }
  }
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "joint_owner_added", actor_user_id: userId, detail: { relationship_id: res.relationshipId, mode, emailed } });
  const { data: siblings } = await d.from("investor_onboardings").select("id").eq("investment_profile_id", profile.id).is("removed_at", null);
  await reconcileAfter(((siblings ?? []) as any[]).map((s) => String(s.id)), { actorUserId: userId, trigger: "joint_owner_added" });
  return { ok: true, relationshipId: res.relationshipId, mode, emailed };
}

/** A trust answers how it is taxed and, with its own EIN, whether it is registered with a state. */
export async function saveTrustAnswers(userId: string, input: { onboardingId: string; taxIdType?: "ssn" | "ein" | null; registered?: boolean | null; state?: string | null; registrationNumber?: string | null; reason?: string | null }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile || String(profile.profile_type) !== "trust") fail("These questions are for trusts.");
  if (profile.status === "locked") fail("This investing record is locked.");
  if (a.role === "investor" && await signingStarted(a.row)) fail("Signing has started, so this can no longer be changed here. Ask the fund or Harmonious.");
  const patch: Record<string, unknown> = {};
  if (input.taxIdType && input.taxIdType !== profile.tax_id_type) {
    // A saved tax number keeps its recorded kind: the number is changed under tax details, never re-labelled here.
    if (profile.tax_id_type && text(profile.tax_id_last4)) fail(`A tax number is already saved as ${profile.tax_id_type === "ssn" ? "a trustee's Social Security number" : "the trust's own EIN"}. Change the number under tax details first.`);
    if (profile.tax_id_type && a.role !== "investor" && !text(input.reason)) fail("Add a short reason for correcting how this trust is taxed.");
    patch["tax_id_type"] = input.taxIdType;
  }
  const taxType = (patch["tax_id_type"] as string | undefined) ?? profile.tax_id_type;
  if (taxType === "ssn") { if (profile.trust_registered !== null) patch["trust_registered"] = null; }
  else if (typeof input.registered === "boolean") patch["trust_registered"] = input.registered;
  const registered = "trust_registered" in patch ? patch["trust_registered"] : profile.trust_registered;
  if (registered === true) {
    const state = usStateCode(input.state) ?? usStateCode(text(profile.details?.jurisdiction));
    if (!state) fail("Choose the state the trust is registered in.");
    const details = { ...(profile.details ?? {}), jurisdiction: state, ...(text(input.registrationNumber) ? { registration_number: text(input.registrationNumber) } : {}) };
    patch["details"] = details;
  }
  if (!Object.keys(patch).length) return { ok: true, changed: false };
  const { error } = await d.from("investment_profiles").update(patch).eq("id", profile.id);
  if (error) fail("Those answers could not be saved. Please try again.");
  await logChanges(d, a.row, profile, patch, userId, a.role);
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "trust_answers_saved", actor_user_id: userId, detail: { tax: taxType ?? null, registered: registered ?? null, reason: text(input.reason) } });
  await reconcileAfter([a.row.id], { actorUserId: userId, trigger: "trust_answers_saved" });
  // A registered trust is looked up once, the same way a company is.
  if (registered === true && profile.trust_registered !== true) {
    const { queueCompanyLookup } = await import("@/lib/entity-check.server");
    await queueCompanyLookup(String(profile.id), userId);
  }
  return { ok: true, changed: true };
}

/** Harmonious or the fund's manager confirms what kind of investor this is. One investor at a time; never the investor themselves. */
export async function confirmInvestingType(userId: string, input: { onboardingId: string; type: string; coupleMode?: "both" | "one_acts" | null; reason?: string | null }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  if (a.role === "investor") fail("Ask the fund or Harmonious to change how you are investing.");
  if (a.row.investor_user_id === userId) fail("You can't confirm the type on your own investment.");
  if (!CONFIRMABLE.has(input.type)) fail("Choose one person, a couple, a trust, a company type or a retirement account.");
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile) fail("This investor has no investing record yet.");
  if (profile.status === "locked") fail("This investing record is locked. Ask Harmonious to unlock it first.");
  const changing = String(profile.profile_type) !== input.type;
  if (changing && a.role === "manager") {
    const { exclusiveRecord } = await import("@/lib/manager-edit-window.server");
    const { data: full } = await d.from("investor_onboardings").select("*").eq("id", a.row.id).maybeSingle();
    if (!(await exclusiveRecord(full, "investment_profile_id"))) fail("This investor also invests in another fund, so Harmonious needs to confirm the type.");
  }
  if (changing && await signingStarted(a.row) && !text(input.reason)) fail("Papers are already signed for this investor. Add a short reason for the change; the signed papers stay as they are.");
  const patch: Record<string, unknown> = { profile_type: input.type, type_confirmed_at: new Date().toISOString(), type_confirmed_by: userId, needs_type_confirmation: false };
  patch["couple_mode"] = input.type === "joint" ? (input.coupleMode ?? profile.couple_mode ?? "both") : null;
  if (input.type !== "trust" && profile.trust_registered !== null) patch["trust_registered"] = null;
  const { error } = await d.from("investment_profiles").update(patch).eq("id", profile.id);
  if (error) fail("The type could not be saved. Please try again.");
  await logChanges(d, a.row, profile, patch, userId, a.role);
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "investing_type_confirmed", actor_user_id: userId, detail: { from: profile.profile_type, to: input.type, reason: text(input.reason) } });
  const { data: siblings } = await d.from("investor_onboardings").select("id").eq("investment_profile_id", profile.id).is("removed_at", null);
  await reconcileAfter(((siblings ?? []) as any[]).map((s) => String(s.id)), { actorUserId: userId, trigger: "investing_type_confirmed" });
  return { ok: true, changed: changing, profileType: input.type };
}

/** Investors in one fund whose type a person should confirm. Reads only; nothing is changed. */
export async function typeReviewList(userId: string, fundId: string) {
  const actor = await investorDeskActor(userId, fundId);
  const d = await db();
  const { data: obs, error } = await d.from("investor_onboardings").select("id, investment_profile_id, investor_user_id, is_test_investor")
    .eq("offering_id", fundId).is("removed_at", null).is("merged_into_onboarding_id", null).not("investment_profile_id", "is", null).order("id").limit(2000);
  if (error) fail("This fund's investors couldn't be loaded. Try again.");
  const rows = (obs ?? []) as any[];
  const ids = [...new Set(rows.map((r) => String(r.investment_profile_id)))];
  const profiles = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await d.from("investment_profiles").select("id, profile_type, legal_name, display_label, tax_id_type, trust_registered, type_confirmed_at, needs_type_confirmation, status").in("id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as any[]) profiles.set(String(p.id), p);
  }
  const seen = new Set<string>();
  const items = rows.flatMap((r) => {
    const p = profiles.get(String(r.investment_profile_id));
    if (!p || seen.has(String(p.id))) return [];
    seen.add(String(p.id));
    const review = typeReview({ profileType: p.profile_type, legalName: p.legal_name ?? p.display_label, taxIdType: p.tax_id_type, trustRegistered: p.trust_registered, typeConfirmedAt: p.type_confirmed_at, flagged: p.needs_type_confirmation });
    if (!review.reasons.length) return [];
    return [{
      onboardingId: String(r.id), name: text(p.legal_name) ?? text(p.display_label) ?? "Unnamed investor", profileType: String(p.profile_type),
      reasons: review.reasons, suggested: review.suggested, suggestedLabel: SUGGESTED_LABEL[review.suggested],
      own: r.investor_user_id === actor.userId, locked: p.status === "locked",
    }];
  });
  return { items: items.sort((x, y) => x.name.localeCompare(y.name)), total: seen.size };
}

/** Email the other person on a couple's investment one link to sign their consent. At most once a day. */
export async function requestCoupleConsent(userId: string, input: { onboardingId: string }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  const d = await db();
  const profile = await profileFor(d, a.row);
  if (!profile || effectiveCoupleMode(profile.profile_type, profile.couple_mode) !== "one_acts") fail("A consent is only needed when one of a couple acts for both.");
  const others = await jointOwners(d, profile.id);
  const other = others[0]?.persons;
  if (!other) fail("Add the other person on this investment first.");
  const email = text(other.email)?.toLowerCase();
  if (!email) fail("Add an email address for the other person first.");
  const existing = await latestConsent(d, profile.id);
  if (existing?.signed_at && !existing.withdrawn_at) fail("The consent is already signed.");
  if (existing?.last_sent_at && Date.now() - Date.parse(existing.last_sent_at) < DAY) fail("The consent link was sent in the last day. Try again tomorrow.");
  const responsibleId = profile.responsible_person_id ?? a.row.person_id ?? profile.person_id;
  if (!responsibleId || responsibleId === other.id) fail("Choose who acts for both before asking for the consent.");
  const { data: responsible } = await d.from("persons").select("legal_first_name, legal_last_name, preferred_name, email").eq("id", responsibleId).maybeSingle();
  const { data: fund } = await d.from("offerings").select("name").eq("id", a.row.offering_id).maybeSingle();
  const fundName = text(fund?.name) ?? "the fund";
  const { generateLinkToken } = await import("@/lib/fund-onboarding-link");
  const token = generateLinkToken();
  const now = new Date();
  const { data: created, error } = await d.from("joint_account_consents").insert({
    profile_id: profile.id, onboarding_id: a.row.id, consenting_person_id: other.id, responsible_person_id: responsibleId, token_hash: await sha256(token),
    sent_to: email, last_sent_at: now.toISOString(), expires_at: new Date(now.getTime() + 30 * DAY).toISOString(),
    consent_text: `${consentText({ fundName, responsibleName: personName(responsible), consentingName: personName(other) })}\n\nVersion ${CONSENT_VERSION}`, requested_by: userId,
  }).select("id").single();
  if (error) fail("The consent could not be prepared. Please try again.");
  const { appUrl } = await import("@/lib/app-origins");
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const result = await sendTemplateEmail("manager-alert", email, {
    idempotencyKey: `couple-consent-${created.id}`,
    templateData: {
      managerName: personName(other), headline: "Please sign your consent",
      intro: `${personName(responsible)} is completing your joint investment in ${fundName} for both of you.\nBefore it can go ahead, we need your consent. It takes about a minute and you do not need an account.`,
      details: [{ label: "Fund", value: fundName }, { label: "Acting for both of you", value: personName(responsible) }],
      portalUrl: appUrl("client", `/couple-consent/${token}`), personal: true,
    },
  });
  const sent = (result as any)?.sent !== false;
  if (!sent) await d.from("joint_account_consents").update({ last_sent_at: null }).eq("id", created.id);
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "couple_consent_requested", actor_user_id: userId, detail: { sent } });
  if (!sent) fail("That email address can't receive this message. Check the other person's email and try again.");
  return { ok: true, sentTo: email };
}

async function consentByToken(d: any, token: string) {
  const { tokenLooksValid } = await import("@/lib/fund-onboarding-link");
  if (!tokenLooksValid(token)) return null;
  const { data } = await d.from("joint_account_consents").select("*").eq("token_hash", await sha256(token)).maybeSingle();
  return data ?? null;
}

/** What the consent page shows before sign-in: the wording only. No amounts, contact details or other records. */
export async function coupleConsentView(token: string) {
  const d = await db();
  const row = await consentByToken(d, token);
  if (!row) return { state: "not_found" as const };
  if (row.withdrawn_at) return { state: "withdrawn" as const };
  if (row.signed_at) return { state: "signed" as const, signedAt: String(row.signed_at) };
  if (Date.parse(row.expires_at) < Date.now()) return { state: "expired" as const };
  return { state: "open" as const, text: String(row.consent_text) };
}

/** The other person signs. Recorded once and never edited; the investment's remaining steps are refreshed. */
export async function signCoupleConsent(input: { token: string; typedName: string; ip: string | null }) {
  const d = await db();
  const row = await consentByToken(d, input.token);
  if (!row || row.withdrawn_at) fail("This consent link is not available. Ask for a new one.");
  if (row.signed_at) return { ok: true, already: true };
  if (Date.parse(row.expires_at) < Date.now()) fail("This consent link has expired. Ask for a new one.");
  const typed = input.typedName.trim().replace(/\s+/g, " ");
  const { data: person } = await d.from("persons").select("legal_first_name, legal_last_name").eq("id", row.consenting_person_id).maybeSingle();
  const last = String(person?.legal_last_name ?? "").trim().toLowerCase();
  if (typed.length < 3 || (last && !typed.toLowerCase().includes(last))) fail("Type your full legal name as your signature.");
  const now = new Date().toISOString();
  const { data: done } = await d.from("joint_account_consents").update({ signed_at: now, typed_name: typed, signed_ip: input.ip }).eq("id", row.id).is("signed_at", null).select("id");
  if (!(done ?? []).length) return { ok: true, already: true };
  if (row.onboarding_id) {
    const { data: ob } = await d.from("investor_onboardings").select("id, offering_id").eq("id", row.onboarding_id).maybeSingle();
    if (ob) await d.from("investor_onboarding_events").insert({ onboarding_id: ob.id, offering_id: ob.offering_id, event: "couple_consent_signed", actor_user_id: null, detail: { consent_id: row.id } });
  }
  // The other person can view the investment: they become a view-only point of contact, on the authority of whoever asked for the consent.
  if (row.onboarding_id && row.requested_by && row.sent_to) {
    try {
      const { assignParticipant } = await import("@/lib/onboarding-participants.server");
      await assignParticipant(String(row.requested_by), { onboardingId: String(row.onboarding_id), role: "contact", fullName: [person?.legal_first_name, person?.legal_last_name].filter(Boolean).join(" ") || typed, email: String(row.sent_to) });
    } catch (e) { console.error("[couple-consent] view access not added", e instanceof Error ? e.message : "error"); }
  }
  const { data: siblings } = await d.from("investor_onboardings").select("id").eq("investment_profile_id", row.profile_id).is("removed_at", null);
  await reconcileAfter(((siblings ?? []) as any[]).map((s) => String(s.id)), { actorUserId: null, trigger: "couple_consent_signed" });
  return { ok: true, already: false };
}

/** Harmonious or the fund's manager records that the other person withdrew their consent. The signed record is kept. */
export async function withdrawCoupleConsent(userId: string, input: { onboardingId: string; reason: string }) {
  const a = await assertOnboardingAccess(userId, input.onboardingId);
  if (a.role === "investor") fail("Ask the fund or Harmonious to record a withdrawn consent.");
  if (!text(input.reason)) fail("Add a short reason.");
  const d = await db();
  const profile = await profileFor(d, a.row);
  const c = profile ? await latestConsent(d, profile.id) : null;
  if (!c || c.withdrawn_at) fail("There is no consent to withdraw.");
  if (c.signed_at && await signingStarted(a.row)) fail("The documents are already signed, so the consent can no longer be withdrawn here.");
  await d.from("joint_account_consents").update({ withdrawn_at: new Date().toISOString() }).eq("id", c.id);
  await d.from("investor_onboarding_events").insert({ onboarding_id: a.row.id, offering_id: a.row.offering_id, event: "couple_consent_withdrawn", actor_user_id: userId, detail: { reason: text(input.reason) } });
  await reconcileAfter([a.row.id], { actorUserId: userId, trigger: "couple_consent_withdrawn" });
  return { ok: true };
}
