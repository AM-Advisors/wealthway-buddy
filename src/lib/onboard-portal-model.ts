/**
 * /onboard - the lightweight investor onboarding presentation (on the client address).
 *
 * Pure projection of the authoritative requirement results for ONE
 * investment into the existing form panels. The visible step grid, resume
 * destination and progress come from the canonical investor journey.
 * Nothing here stores progress: every state is derived on the server.
 */
import { CLIENT_ORIGIN_DEFAULT } from "@/lib/app-origins";
import type { RequirementKey, RequirementResult } from "@/lib/investor-onboarding-model";
import { verificationAllowsSigning, signingRequirementSatisfied } from "@/lib/investor-onboarding-model";
import type { JourneyStep } from "@/lib/investor-journey-model";

/** Investor onboarding lives on the client address so one sign-in covers every step. */
export const ONBOARD_ORIGIN = CLIENT_ORIGIN_DEFAULT;

export const PORTAL_STEPS = ["verification", "accreditation", "documents"] as const;
export type PortalStep = (typeof PORTAL_STEPS)[number];

export const PORTAL_STEP_LABELS: Record<PortalStep, string> = {
  verification: "Verification",
  accreditation: "Accreditation",
  documents: "Documents",
};

/** Internal requirements behind each step. Funding is intentionally absent. */
export const PORTAL_STEP_REQUIREMENTS: Record<PortalStep, readonly RequirementKey[]> = {
  verification: [
    "investment_profile",
    "beneficial_owners",
    "identity_verification",
    "entity_verification",
    "aml",
    "tax_classification",
    "bsa_aml",
    "bad_actor",
  ],
  accreditation: ["accreditation", "eligibility"],
  documents: ["tax_documentation", "subscription_questionnaire", "certifications", "subscription_documents", "signature"],
};

export type PortalStepState = "complete" | "not_applicable" | "action_required" | "in_review" | "locked";

export type PortalStepView = { key: PortalStep; label: string; state: PortalStepState; waitingOnFund?: boolean };

function stateOf(results: RequirementResult[]): PortalStepState {
  if (results.length === 0 || results.every((r) => r.state === "not_applicable")) return "not_applicable";
  const relevant = results.filter((r) => r.state !== "not_applicable");
  if (relevant.every((r) => r.state === "valid")) return "complete";
  if (relevant.some((r) => r.state === "missing" || r.state === "refresh_required")) return "action_required";
  return "in_review";
}

const done = (s: PortalStepState) => s === "complete" || s === "not_applicable";

/** The identity check itself (ID, company check, owners, screening), without the questions grouped into the same step. */
const IDENTITY_CHECK_KEYS: readonly RequirementKey[] = ["identity_verification", "entity_verification", "beneficial_owners", "aml"];

/**
 * State of the "Verify Your Identity" card. A finished identity check reads as
 * finished even while financial background or tax questions in the same step
 * are still open; the step itself stays open until those are answered.
 */
export function identityCheckState(requirements: RequirementResult[]): PortalStepState {
  return stateOf(requirements.filter((r) => IDENTITY_CHECK_KEYS.includes(r.key)));
}

/** Canonical readiness item, as the server sends it to the portal. */
export type PortalReadinessItem = { key: string; label: string; status: string };

/**
 * State of the "Verify Your Identity" card from the canonical readiness items
 * (the same items Operations shows), limited to the identity check itself.
 */
export function identityCheckFromReadiness(items: PortalReadinessItem[]): PortalStepState {
  const relevant = items.filter((i) => (IDENTITY_CHECK_KEYS as readonly string[]).includes(i.key));
  const open = relevant.filter((i) => i.status !== "not_applicable");
  if (open.length === 0) return "not_applicable";
  if (open.every((i) => i.status === "complete")) return "complete";
  if (open.some((i) => i.status === "not_started" || i.status === "needs_investor" || i.status === "blocked")) return "action_required";
  return "in_review";
}

/** Entity investors still need to list owners/controllers/signers (canonical readiness). */
export function ownersNeededFromReadiness(items: PortalReadinessItem[]): boolean {
  const o = items.find((i) => i.key === "beneficial_owners");
  return Boolean(o && (o.status === "not_started" || o.status === "needs_investor"));
}

const journeyDone = (s: string | undefined) => s === "complete" || s === "not_applicable";

/** A canonical journey step is finished. */
export function journeyStepDone(journey: { key: JourneyStep; state: string }[], key: JourneyStep): boolean {
  return journeyDone(journey.find((s) => s.key === key)?.state);
}

/** Onboarding complete (About You, Verification and Sign done) from the canonical journey; funding is separate. */
export function portalCompleteFromJourney(journey: { key: JourneyStep; state: string }[]): boolean {
  return journey.length > 0 && (["about", "verification", "sign"] as const).every((k) => journeyStepDone(journey, k));
}

export const identityCheckDone = (requirements: RequirementResult[]) => done(identityCheckState(requirements));

/**
 * Steps unlock in order. A signature is only ever counted when the engine
 * reports it valid, which requires provider-confirmed completion.
 */
export function portalSteps(requirements: RequirementResult[]): PortalStepView[] {
  const pick = (s: PortalStep) => requirements.filter((r) => PORTAL_STEP_REQUIREMENTS[s].includes(r.key));
  const hasProfile = requirements.some((r) => r.key === "investment_profile" && r.state === "valid");
  const verification = hasProfile ? stateOf(pick("verification")) : "action_required";
  let accreditation = stateOf(pick("accreditation"));
  if (accreditation !== "not_applicable" && !done(verification) && verification !== "in_review") accreditation = "locked";
  // Investor signed everything; only the fund's countersignature is left. Not done, but nothing for the investor to do.
  const docReqs = pick("documents");
  const waitingOnFund = docReqs.some((r) => r.key === "signature" && r.awaitingCountersign === true);
  let documents = stateOf(docReqs.map((r) => (r.key === "signature" && r.awaitingCountersign ? { ...r, state: "review_required" as const } : r)));
  if (!done(documents) && (!hasProfile || !verificationAllowsSigning(requirements)
    || !pick("verification").every(signingRequirementSatisfied))) documents = "locked";
  const out: [PortalStep, PortalStepState][] = [
    ["verification", verification],
    ["accreditation", accreditation],
    ["documents", documents],
  ];
  return out.map(([key, state]) => ({ key, label: PORTAL_STEP_LABELS[key], state,
    ...(key === "documents" && waitingOnFund && state === "in_review" ? { waitingOnFund: true } : {}) }));
}

export type PortalView = PortalStep | "completed";

/** Canonical journey navigation opens the existing authorized portal panel for that step. */
export function portalViewForJourneyStep(step: JourneyStep, steps: PortalStepView[]): PortalView {
  if (step === "sign") return "documents";
  if (step === "fund") return "completed";
  if (step === "about") return "verification";
  const verification = steps.find((s) => s.key === "verification");
  const accreditation = steps.find((s) => s.key === "accreditation");
  const verificationFinished = verification?.state === "complete" || verification?.state === "not_applicable" || verification?.state === "in_review";
  if (verificationFinished && accreditation && (accreditation.state === "action_required" || accreditation.state === "in_review")) return "accreditation";
  return "verification";
}

/** Where a returning investor lands: the first step still needing them. */
export function portalResumeStep(steps: PortalStepView[]): PortalView {
  const firstAction = steps.find((s) => s.state === "action_required");
  if (firstAction) return firstAction.key;
  if (steps.every((s) => done(s.state))) return "completed";
  const firstOpen = steps.find((s) => s.state === "in_review");
  return firstOpen?.key ?? "verification";
}

/** Onboarding complete ≠ admitted ≠ funded. */
export function portalComplete(steps: PortalStepView[]): boolean {
  return steps.every((s) => done(s.state));
}

/** Manager-safe progress label. Never exposes evidence or provider detail. */
export const MANAGER_PORTAL_STATUSES = [
  "Invitation sent",
  "Verification",
  "Accreditation",
  "Documents",
  "Investor signed: awaiting fund countersignature",
  "Complete",
] as const;
export type ManagerPortalStatus = (typeof MANAGER_PORTAL_STATUSES)[number];

export function managerPortalStatus(input: {
  invitedOnly?: boolean;
  requirements: RequirementResult[];
  stage?: string | null;
  acceptedAt?: string | null;
}): ManagerPortalStatus {
  if (input.invitedOnly) return "Invitation sent";
  if (input.acceptedAt || ["accepted", "approved_to_fund", "awaiting_funds", "funded", "closed"].includes(String(input.stage ?? ""))) {
    return "Complete";
  }
  const steps = portalSteps(input.requirements);
  const needs = steps.find((s) => s.state === "action_required" || s.state === "locked");
  if (needs) return PORTAL_STEP_LABELS[needs.key] as ManagerPortalStatus;
  return "Investor signed: awaiting fund countersignature";
}

/** The single emailed entry point. Only the opaque invitation reference is in the URL. */
export function onboardInvitationUrl(reference: string, origin: string = ONBOARD_ORIGIN): string {
  if (!/^[A-Za-z0-9]{16,64}$/.test(reference)) throw new Error("Invalid invitation reference.");
  return `${origin.replace(/\/+$/, "")}/onboard/${reference}`;
}

/** Only in-portal paths may be used as a return destination from providers. */
export function safeOnboardReturnPath(path: unknown): string | null {
  if (typeof path !== "string") return null;
  return /^\/onboard\/i\/[0-9a-f-]{36}$/i.test(path) ? path : null;
}
