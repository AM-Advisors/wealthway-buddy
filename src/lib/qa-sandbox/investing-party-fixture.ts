/** Fictional couple, trust and company for the "Who is investing" walkthrough. Same rules as the real card; nothing is saved, emailed or looked up. */
import { SUGGESTED_LABEL, TRUST_PATH_LABEL, consentText, effectiveCoupleMode, startChoiceFor, trustItems, trustNextQuestion, trustPath, typeReview } from "../investing-party-model";

export const QA_INVESTING_PARTY_FNS = ["investingPartyCardFn", "saveCoupleChoiceFn", "addJointOwnerFn", "saveTrustAnswersFn", "confirmInvestingTypeFn", "typeReviewListFn", "requestCoupleConsentFn", "withdrawCoupleConsentFn", "coupleConsentViewFn", "signCoupleConsentFn"] as const;
export const QA_COUPLE_ID = "0d000000-0000-4000-8000-0000000000a1";
export const QA_TRUST_ID = "0d000000-0000-4000-8000-0000000000a2";
export const QA_LLC_ID = "0d000000-0000-4000-8000-0000000000a3";
export const QA_CONSENT_TOKEN = "qa-fictional-consent-link-000000000000000001";

interface Party { id: string; name: string; profileType: string; taxIdType: string | null; trustRegistered: boolean | null; coupleMode: string | null; confirmedAt: string | null; state: string | null; other: { name: string; email: string } | null; otherRemoved: boolean }
export function createQaInvestingParty() {
  return {
    parties: [
      { id: QA_COUPLE_ID, name: "Stacy & Vincent Example", profileType: "other_entity", taxIdType: null, trustRegistered: null, coupleMode: null, confirmedAt: null, state: null, other: { name: "Vincent Example", email: "vincent@example.test" }, otherRemoved: false },
      { id: QA_TRUST_ID, name: "Example Family Trust", profileType: "trust", taxIdType: null, trustRegistered: null, coupleMode: null, confirmedAt: null, state: null, other: null, otherRemoved: false },
      { id: QA_LLC_ID, name: "Blake Example LLC", profileType: "llc", taxIdType: "ein", trustRegistered: null, coupleMode: null, confirmedAt: null, state: null, other: null, otherRemoved: false },
    ] as Party[],
    consent: { status: "none" as "none" | "sent" | "signed" | "withdrawn", sentAt: 0, typedName: null as string | null },
    emails: [] as { to: string }[], lookupsQueued: 0,
  };
}
type State = ReturnType<typeof createQaInvestingParty>;
const review = (p: Party) => typeReview({ profileType: p.profileType, legalName: p.name, taxIdType: p.taxIdType, trustRegistered: p.trustRegistered, typeConfirmedAt: p.confirmedAt });
const DAY = 24 * 3_600_000;

export function qaInvestingPartyCall(name: string, data: any, state: { investingParty?: State; role?: string }) {
  const st = (state.investingParty ??= createQaInvestingParty());
  const reviewer = state.role !== "investor";
  if (name === "typeReviewListFn") {
    if (!reviewer) throw new Error("you do not manage that fund.");
    const items = st.parties.map((p) => ({ p, r: review(p) })).filter((x) => x.r.reasons.length)
      .map(({ p, r }) => ({ onboardingId: p.id, name: p.name, profileType: p.profileType, reasons: r.reasons, suggested: r.suggested, suggestedLabel: SUGGESTED_LABEL[r.suggested], own: false, locked: false }));
    return { items, total: st.parties.length };
  }
  if (name === "coupleConsentViewFn") {
    if (data?.token !== QA_CONSENT_TOKEN || st.consent.status === "none") return { state: "not_found" };
    if (st.consent.status === "withdrawn") return { state: "withdrawn" };
    if (st.consent.status === "signed") return { state: "signed", signedAt: new Date().toISOString() };
    return { state: "open", text: consentText({ fundName: "Example Fund", responsibleName: "Stacy Example", consentingName: "Vincent Example" }) };
  }
  if (name === "signCoupleConsentFn") {
    if (data?.token !== QA_CONSENT_TOKEN || st.consent.status !== "sent") throw new Error("This consent link is not available. Ask for a new one.");
    if (!String(data.typedName ?? "").toLowerCase().includes("example")) throw new Error("Type your full legal name as your signature.");
    st.consent = { ...st.consent, status: "signed", typedName: String(data.typedName) };
    return { ok: true, already: false };
  }
  const p = st.parties.find((x) => x.id === data?.onboardingId);
  if (!p) throw new Error("Only the fictional investors are available.");
  if (name === "investingPartyCardFn") {
    const r = review(p);
    const path = p.profileType === "trust" ? trustPath(p.taxIdType, p.trustRegistered) : null;
    const mode = effectiveCoupleMode(p.profileType, p.coupleMode);
    return {
      hasProfile: true, role: reviewer ? (state.role === "staff" ? "staff" : "manager") : "investor", profileType: p.profileType, startChoice: startChoiceFor(p.profileType), name: p.name,
      canAnswer: true, canConfirmType: reviewer, signingStarted: false,
      couple: mode ? { mode, others: p.other && !p.otherRemoved ? [{ name: p.other.name, email: p.other.email, verified: false }] : [], consent: { status: st.consent.status, sentTo: st.consent.status === "none" ? null : p.other?.email ?? null, signedAt: st.consent.status === "signed" ? new Date().toISOString() : null, canSendAgain: !st.consent.sentAt || Date.now() - st.consent.sentAt >= DAY }, canAddOther: true } : null,
      trust: path ? { path, label: TRUST_PATH_LABEL[path], next: trustNextQuestion(path), items: trustItems(path), taxNumberOnFile: false, state: p.state, registrationNumber: null } : null,
      review: reviewer ? { reasons: r.reasons, suggested: r.suggested, suggestedLabel: SUGGESTED_LABEL[r.suggested], confirmedAt: p.confirmedAt } : null,
    };
  }
  if (name === "confirmInvestingTypeFn") {
    if (!reviewer) throw new Error("Ask the fund or Harmonious to change how you are investing.");
    if (data.type === "other_entity") throw new Error("Choose one person, a couple, a trust, a company type or a retirement account.");
    const changed = p.profileType !== data.type;
    Object.assign(p, { profileType: data.type, confirmedAt: new Date().toISOString(), coupleMode: data.type === "joint" ? (p.coupleMode ?? "both") : null });
    return { ok: true, changed, profileType: data.type };
  }
  if (name === "saveCoupleChoiceFn") {
    if (!["joint", "individual"].includes(p.profileType)) throw new Error("This choice is for investments held by a couple.");
    if (data.choice === "individual") Object.assign(p, { profileType: "individual", coupleMode: null, otherRemoved: true });
    else Object.assign(p, { profileType: "joint", coupleMode: data.choice });
    return { ok: true, choice: data.choice };
  }
  if (name === "addJointOwnerFn") {
    if (p.profileType !== "joint") throw new Error("This is only for investments held by a couple.");
    const email = String(data.email ?? "").trim().toLowerCase();
    const full = `${String(data.firstName ?? "").trim()} ${String(data.lastName ?? "").trim()}`.trim();
    p.other = { name: full, email };
    p.otherRemoved = false;
    const mode = effectiveCoupleMode(p.profileType, p.coupleMode) ?? "both";
    if (mode === "both") st.emails.push({ to: email });
    return { ok: true, relationshipId: "0d000000-0000-4000-8000-0000000000f1", mode, emailed: mode === "both" };
  }
  if (name === "saveTrustAnswersFn") {
    if (p.profileType !== "trust") throw new Error("These questions are for trusts.");
    if (data.taxIdType) p.taxIdType = data.taxIdType;
    if (p.taxIdType === "ssn") p.trustRegistered = null;
    else if (typeof data.registered === "boolean") {
      if (data.registered && !data.state) throw new Error("Choose the state the trust is registered in.");
      if (data.registered && p.trustRegistered !== true) st.lookupsQueued += 1;
      p.trustRegistered = data.registered; if (data.registered) p.state = data.state;
    }
    return { ok: true, changed: true };
  }
  if (name === "requestCoupleConsentFn") {
    if (effectiveCoupleMode(p.profileType, p.coupleMode) !== "one_acts") throw new Error("A consent is only needed when one of a couple acts for both.");
    if (!p.other || p.otherRemoved) throw new Error("Add the other person on this investment first.");
    if (st.consent.sentAt && Date.now() - st.consent.sentAt < DAY) throw new Error("The consent link was sent in the last day. Try again tomorrow.");
    st.consent = { status: "sent", sentAt: Date.now(), typedName: null };
    st.emails.push({ to: p.other.email });
    return { ok: true, sentTo: p.other.email };
  }
  if (name === "withdrawCoupleConsentFn") {
    if (!reviewer) throw new Error("Ask the fund or Harmonious to record a withdrawn consent.");
    st.consent = { ...st.consent, status: "withdrawn" };
    return { ok: true };
  }
  throw new Error("That action is not part of the fictional walkthrough.");
}
