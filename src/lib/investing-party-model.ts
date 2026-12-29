/**
 * Who is investing: one person, a couple, a trust, a company or a retirement account.
 * Pure rules only. The answer decides which questions and checks apply, so a couple is never
 * asked for company owners and an ordinary family trust is never sent to a company registry.
 * Nothing here changes a record; a person confirms every type change one investor at a time.
 */
import { normalizeCompanyName } from "@/lib/entity-check-model";

export type StartChoice = "me" | "couple" | "trust" | "company" | "retirement";
export const START_CHOICES: { key: StartChoice; label: string; hint: string }[] = [
  { key: "me", label: "Just me", hint: "The investment is in your own name." },
  { key: "couple", label: "Me and my spouse or partner", hint: "The investment is in both your names." },
  { key: "trust", label: "A trust", hint: "A family, living or other trust is the investor." },
  { key: "company", label: "A company, partnership or fund", hint: "An LLC, corporation, partnership, family office or foundation." },
  { key: "retirement", label: "A retirement account", hint: "An IRA or other retirement account." },
];

export const COMPANY_KINDS: { key: string; label: string }[] = [
  { key: "llc", label: "LLC" }, { key: "corporation", label: "Corporation" }, { key: "partnership", label: "Partnership (LP, LLP)" },
  { key: "family_office", label: "Family office" }, { key: "foundation", label: "Foundation" },
];
const COMPANY_TYPES = new Set(COMPANY_KINDS.map((k) => k.key));

export type CoupleMode = "both" | "one_acts";
export type CoupleChoice = CoupleMode | "individual";
export const COUPLE_CHOICES: { key: CoupleChoice; label: string; hint: string }[] = [
  { key: "both", label: "Both of us", hint: "You are both named, you each confirm your identity and you both sign." },
  { key: "one_acts", label: "One of us acts for both", hint: "The investment stays in both names. One of you confirms identity, answers the questions and signs. The other signs a short consent once and can view the investment." },
  { key: "individual", label: "Only one of us is investing", hint: "The investment is in one name only. The other person is not on it." },
];

/** The starting choice that matches a recorded type; null for "Other entity", which a person must confirm. */
export function startChoiceFor(profileType: string | null | undefined): StartChoice | null {
  const t = String(profileType ?? "");
  if (t === "individual") return "me";
  if (t === "joint") return "couple";
  if (t === "trust") return "trust";
  if (t === "ira" || t === "retirement_plan") return "retirement";
  if (COMPANY_TYPES.has(t)) return "company";
  return null;
}

/** The recorded type for a starting choice. "Other entity" is never produced. */
export function profileTypeFor(choice: StartChoice, opts: { couple?: CoupleChoice | null; companyKind?: string | null } = {}): string | null {
  if (choice === "me") return "individual";
  if (choice === "couple") return opts.couple ? (opts.couple === "individual" ? "individual" : "joint") : null;
  if (choice === "trust") return "trust";
  if (choice === "retirement") return "ira";
  return opts.companyKind && COMPANY_TYPES.has(opts.companyKind) ? opts.companyKind : null;
}

/** An existing joint record with no recorded choice keeps today's rule: both verify. */
export const effectiveCoupleMode = (profileType: unknown, mode: unknown): CoupleMode | null =>
  profileType === "joint" ? (mode === "one_acts" ? "one_acts" : "both") : null;

/** What the second person on a couple's investment owes. */
export function secondOwnerNeeds(mode: CoupleMode): { identityCheck: boolean; signs: boolean; consent: boolean; access: "full" | "view" } {
  return mode === "both" ? { identityCheck: true, signs: true, consent: false, access: "full" } : { identityCheck: false, signs: false, consent: true, access: "view" };
}

/** What is still owed by the other person on a couple's investment; null when nothing is. */
export function coupleGap(input: { mode: CoupleMode; secondOwners: { verified: boolean }[]; consentSigned: boolean }): string | null {
  if (!input.secondOwners.length) return "Add the other person on this investment.";
  if (input.mode === "both") {
    const n = input.secondOwners.filter((p) => !p.verified).length;
    return n ? "The other person still needs to confirm their identity." : null;
  }
  return input.consentSigned ? null : "The other person still needs to sign their consent.";
}

export type TrustPath = "unanswered" | "ssn" | "ein_unanswered" | "ein_unregistered" | "ein_registered";
export function trustPath(taxIdType: string | null | undefined, registered: boolean | null | undefined): TrustPath {
  if (taxIdType === "ssn") return "ssn";
  if (taxIdType === "ein") return registered === true ? "ein_registered" : registered === false ? "ein_unregistered" : "ein_unanswered";
  return "unanswered";
}
export const TRUST_PATH_LABEL: Record<TrustPath, string> = {
  unanswered: "Not answered yet: trustee's Social Security number or the trust's own EIN",
  ssn: "Uses a trustee's Social Security number. No company check.",
  ein_unanswered: "Has its own EIN. Not answered yet: is the trust registered with a state?",
  ein_unregistered: "Has its own EIN and is not registered with a state. A reviewer confirms it from the trust pages.",
  ein_registered: "Has its own EIN and is registered with a state. The registry lookup applies.",
};
/** The one thing to ask a trust next; null once its path is known. */
export function trustNextQuestion(path: TrustPath): string | null {
  if (path === "unanswered") return "Tell us how the trust is taxed: a trustee's Social Security number, or the trust's own EIN.";
  if (path === "ein_unanswered") return "Tell us whether the trust is registered with a state. Most family trusts are not.";
  return null;
}
/** What each trust path asks for, in plain words. */
export function trustItems(path: TrustPath): string[] {
  const pages = "The trust pages that name the trust, its date and its trustees";
  if (path === "ssn") return [pages, "One trustee confirms their identity and signs"];
  if (path === "ein_unregistered") return ["The trust's EIN", `${pages}, and who may sign`, "One trustee confirms their identity and signs"];
  if (path === "ein_registered") return ["The trust's EIN", "The state it is registered in, and its registration number if known", `${pages}, and who may sign`, "One trustee confirms their identity and signs"];
  return [];
}

export type LookupEligibility = { run: boolean; reason: string | null };
/** Whether the registry lookup applies to this investor at all. */
export function lookupEligibility(input: { profileType: string | null | undefined; taxIdType?: string | null | undefined; trustRegistered?: boolean | null | undefined }): LookupEligibility {
  const t = String(input.profileType ?? "");
  if (["individual", "joint"].includes(t)) return { run: false, reason: "This investment is held by people, not a company." };
  if (["ira", "retirement_plan"].includes(t)) return { run: false, reason: "Retirement accounts are not listed in a company registry." };
  if (t === "trust") {
    const path = trustPath(input.taxIdType, input.trustRegistered);
    if (path === "ein_registered") return { run: true, reason: null };
    if (path === "ssn") return { run: false, reason: "This trust runs under a trustee's Social Security number, so it needs no company check." };
    if (path === "ein_unregistered") return { run: false, reason: "This trust is not registered with a state, so there is no registry record to look up. Confirm it from the trust pages and its EIN." };
    return { run: false, reason: trustNextQuestion(path) };
  }
  return { run: true, reason: null };
}

export type SuggestedType = "individual" | "couple" | "trust" | "company" | "retirement";
const TRUST_WORDS = /\b(trust|trustee|ttee|u\/a|dtd)\b/i;
const RETIREMENT_WORDS = /\b(ira|roth|401\s?\(?k\)?|retirement|pension|profit sharing|sep)\b/i;
const COMPANY_WORDS = /\b(llc|l\.l\.c\.?|lp|l\.p\.?|llp|lllp|inc\.?|incorporated|corp\.?|corporation|ltd\.?|limited|plc|gmbh|partners|partnership|holdings|ventures|capital|fund|group|company|associates|investments|enterprises|foundation|family office|spe|spv|series)\b/i;
const COUPLE_JOIN = /\s(&|and)\s/i;

/** A suggestion from the name alone. It is shown to a person and never applied by itself. */
export function suggestInvestingType(name: string | null | undefined): { type: SuggestedType; confident: boolean } {
  const n = (name ?? "").trim();
  if (!n) return { type: "individual", confident: false };
  if (RETIREMENT_WORDS.test(n)) return { type: "retirement", confident: true };
  if (TRUST_WORDS.test(n)) return { type: "trust", confident: true };
  if (COMPANY_WORDS.test(n)) return { type: "company", confident: true };
  if (COUPLE_JOIN.test(n)) return { type: "couple", confident: true };
  const words = normalizeCompanyName(n).split(" ").filter(Boolean);
  const looksLikeAPerson = words.length >= 2 && words.length <= 4 && words.every((w) => /^[a-z]+$/.test(w));
  return { type: looksLikeAPerson ? "individual" : "company", confident: looksLikeAPerson };
}
/** The company kind a legal name states outright ("LLC", "Inc.", "LP"); null when the name does not say. */
export function companyKindFromName(name: string | null | undefined): string | null {
  const n = (name ?? "").toLowerCase();
  if (/\bfamily office\b/.test(n)) return "family_office";
  if (/\bfoundation\b/.test(n)) return "foundation";
  if (/\b(llc|l\.l\.c\.?)\b/.test(n)) return "llc";
  if (/\b(lp|l\.p\.?|llp|lllp|ltd\.?|partnership|partners)\b/.test(n)) return "partnership";
  if (/\b(inc\.?|incorporated|corp\.?|corporation)\b/.test(n)) return "corporation";
  return null;
}

/**
 * The type to record when an import or a quick entry gave no clear type, only a name.
 * It never keeps "Other entity" when the name says more, and it always asks a person to confirm.
 */
export function typeForUnclearEntry(name: string | null | undefined): { profileType: string; needsConfirmation: true } {
  const s = suggestInvestingType(name);
  const profileType = !s.confident ? "other_entity"
    : s.type === "couple" ? "joint" : s.type === "trust" ? "trust" : s.type === "retirement" ? "ira"
    : s.type === "company" ? (companyKindFromName(name) ?? "other_entity") : "other_entity";
  return { profileType, needsConfirmation: true };
}

export const SUGGESTED_LABEL: Record<SuggestedType, string> = { individual: "One person", couple: "A couple", trust: "A trust", company: "A company, partnership or fund", retirement: "A retirement account" };
const suggestedFor = (profileType: string | null | undefined): SuggestedType | null => {
  const c = startChoiceFor(profileType);
  return c === "me" ? "individual" : c === "couple" ? "couple" : c;
};

export interface TypeReviewInput {
  profileType: string | null | undefined; legalName: string | null | undefined; taxIdType?: string | null | undefined;
  trustRegistered?: boolean | null | undefined; typeConfirmedAt?: string | null | undefined; flagged?: boolean | null | undefined;
}
/** Why a person should confirm this investor's type, and what the name suggests. Empty reasons means nothing to confirm. */
export function typeReview(input: TypeReviewInput): { reasons: string[]; suggested: SuggestedType; confident: boolean } {
  const suggestion = suggestInvestingType(input.legalName);
  const reasons: string[] = [];
  const confirmed = Boolean(input.typeConfirmedAt);
  const current = suggestedFor(input.profileType);
  if (!confirmed) {
    if (String(input.profileType) === "other_entity") reasons.push("Recorded as \"Other entity\", which does not say what kind of investor this is.");
    else if (input.flagged) reasons.push("Brought in from an import without a clear investor type.");
    if (current && suggestion.confident && suggestion.type !== current) reasons.push(`The name looks like ${SUGGESTED_LABEL[suggestion.type].toLowerCase()}, but it is recorded as ${SUGGESTED_LABEL[current].toLowerCase()}.`);
  }
  if (String(input.profileType) === "trust") {
    const q = trustNextQuestion(trustPath(input.taxIdType, input.trustRegistered));
    if (q) reasons.push(q);
  }
  return { reasons, suggested: current && confirmed ? current : suggestion.type, confident: suggestion.confident };
}

export const CONSENT_VERSION = "2026-12-29";
/** The wording the second person agrees to when one of a couple acts for both. */
export function consentText(input: { fundName: string; responsibleName: string; consentingName: string }): string {
  return [
    `I, ${input.consentingName}, am a joint owner of the investment in ${input.fundName} held together with ${input.responsibleName}.`,
    `I agree that ${input.responsibleName} may act for both of us on this investment: answer the investor questions, sign the subscription and related documents, and give instructions about it.`,
    "I understand the investment remains in both our names, that I may view it at any time, and that I may withdraw this consent before the documents are signed by telling the fund or Harmonious.",
    "This consent does not let anyone change my identity details or where payments to me are sent without the usual checks.",
  ].join("\n\n");
}
