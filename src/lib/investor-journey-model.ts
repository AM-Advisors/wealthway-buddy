/**
 * The four-step investor experience, derived - never stored.
 *
 *   About You → Verification → Sign → Fund
 *
 * Every step is a read over the canonical readiness result used by Operations.
 * Nothing here creates a second onboarding status; it only adds navigation and
 * plain-language wording to the shared checklist items.
 */
import type {
  OfferingRequirements,
  RequirementKey,
  RequirementResult,
} from "@/lib/investor-onboarding-model";
import { isReconciledFunding } from "@/lib/funding-status";
import { accreditationProofRequired } from "@/lib/accreditation-step";
import { verificationAllowsSigning } from "@/lib/investor-onboarding-model";
import { computeReadiness, type ReadinessResult } from "@/lib/investment-readiness";
import { onboardingChecklist, stepFor, type ChecklistItem, type ChecklistStep } from "@/lib/onboarding-checklist";

export const JOURNEY_STEPS = ["about", "verify", "sign", "fund"] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

export const JOURNEY_STEP_LABELS: Record<JourneyStep, string> = {
  about: "About You",
  verify: "Verification",
  sign: "Sign",
  fund: "Fund",
};

/** Target investor minutes per step (fund documents excluded); the whole flow aims for 10. */
export const STEP_MINUTES: Record<JourneyStep, number> = { about: 2, verify: 3, sign: 4, fund: 1 };

/** Minutes left across steps the investor still has to act on. */
export function minutesLeft(steps: { key: JourneyStep; state: StepState }[]): number {
  return steps.filter((s) => s.state === "action_required" || s.state === "locked").reduce((n, s) => n + STEP_MINUTES[s.key], 0);
}

const JOURNEY_STEP: Record<ChecklistStep, JourneyStep> = { answer: "about", provide: "verify", sign: "sign", fund: "fund" };

/** Every investor surface uses the checklist's canonical requirement grouping. */
export function journeyStepForRequirement(key: RequirementKey): JourneyStep {
  return JOURNEY_STEP[stepFor({ key, stage: "investment_profile" })];
}

export type StepState = "complete" | "action_required" | "in_progress" | "locked";

export type JourneyStepView = {
  key: JourneyStep;
  label: string;
  state: StepState;
  /** Canonical required-item progress, identical to Operations. */
  progressPercent?: number;
  /** Plain-language line. Never a provider response or internal term. */
  message: string;
};

export type JourneyFacts = {
  stage: string;
  approvedToFund: boolean;
  /** The existing funding gate may open early without changing recorded approval. */
  fundingUnlocked?: boolean;
  fundingStatus: string | null;
  investorReportsSent: boolean;
  openInvestorExceptions?: number;
  approvedToFundAt?: string | null;
  acceptedAt?: string | null;
  acceptedAmountCents?: number | null;
  closedAt?: string | null;
  exceptions?: { severity: string; owner: string | null; type?: string | null; detail?: string | null }[];
  priorSubscription?: { fundedCents: number; signedOn: string } | null;
  outsideSubscription?: { signedOn: string } | null;
};

function canonicalStepState(items: ChecklistItem[]): StepState {
  const open = items.filter((item) => item.state !== "done");
  if (!open.length) return "complete";
  if (open.every((item) => item.status === "not_started")) return "locked";
  if (open.some((item) => item.state === "todo" || (item.state === "blocked" && item.waitingOn === "investor"))) return "action_required";
  return "in_progress";
}

/**
 * Four investor steps projected from the exact readiness result Operations renders.
 * Navigation and wording live here; completion, ownership and progress do not.
 */
export function journeyFromReadiness(
  readiness: ReadinessResult,
  requirements: RequirementResult[],
  facts: JourneyFacts,
): JourneyStepView[] {
  const list = onboardingChecklist(readiness.items);
  const pick = (step: ChecklistStep) => list.filter((item) => item.step === step);
  const open = (items: ChecklistItem[]) => items.filter((item) => item.state !== "done");
  const firstOpen = (items: ChecklistItem[]) => open(items)[0];

  const aboutItems = pick("answer");
  const verifyItems = pick("provide");
  const signItems = pick("sign");
  const hasProfile = readiness.items.some((item) => item.key === "investment_profile" && item.status === "complete");

  const about: StepState = hasProfile ? canonicalStepState(aboutItems) : "action_required";
  let verify: StepState = hasProfile ? canonicalStepState(verifyItems) : "locked";
  const verifyOpen = open(verifyItems);
  const onlyAccreditation = verifyOpen.length > 0 && verifyOpen.every((item) => item.key === "accreditation");
  const onlyQuestions = verifyOpen.length > 0 && verifyOpen.every((item) => item.key === "accreditation" || item.key === "eligibility");
  const refresh = verifyOpen.some((item) => item.status === "needs_investor" && item.reason?.toLowerCase().includes("expired"));

  let sign = canonicalStepState(signItems);
  const signOpen = open(signItems);
  const investorSignItems = signOpen.filter((item) => item.waitingOn === "investor");
  const onlyTaxOpen = investorSignItems.length === 1 && investorSignItems[0]?.key === "tax_documentation";
  const signature = readiness.items.find((item) => item.key === "signature");
  const awaitingFund = signature?.status === "needs_fund_manager";
  const signatureDone = signature?.status === "complete";
  const investorSignOpen = investorSignItems.length > 0;
  // A recorded investor signature stays complete while the fund countersigns or accepts.
  if ((awaitingFund || signatureDone) && !investorSignOpen) sign = "complete";
  else if (!hasProfile || about !== "complete" || !verificationAllowsSigning(requirements)) sign = "locked";
  if (verify === "locked" && sign === "complete") verify = "in_progress";

  const funding = readiness.items.find((item) => item.key === "funding");
  const approval = readiness.items.find((item) => item.key === "approved_to_fund");
  const accepted = Boolean(facts.acceptedAt) || ["accepted", "closed"].includes(facts.stage) || Boolean(facts.priorSubscription);
  const fundingOpen = facts.fundingUnlocked ?? (facts.approvedToFund || approval?.status === "complete");
  let fund: StepState = "locked";
  let fundMessage = "Funding opens after the required review and approval.";
  if (funding?.status === "complete" || isReconciledFunding(facts.fundingStatus)) {
    fund = "complete";
    const paperworkOpen = about !== "complete" || verify !== "complete" || sign !== "complete";
    fundMessage = paperworkOpen
      ? "Received. Your paperwork is still required before your investment is complete."
      : "Received. Your investment is complete.";
  } else if (fundingOpen && verify === "complete") {
    if (funding?.status === "needs_investor") {
      fund = "action_required";
      fundMessage = accepted
        ? "Your subscription has been accepted. You can now view secure wiring instructions."
        : "Wiring instructions are available. You can now view them securely.";
    } else {
      fund = "in_progress";
      fundMessage = funding?.reason ?? "Thanks, we'll confirm as soon as your bank transfer is received and matched.";
    }
  } else if (approval?.status === "needs_fund_manager") {
    fundMessage = "The fund manager needs to approve your subscription before funding opens.";
  } else if (verify !== "complete" && sign !== "locked") {
    fundMessage = "Funding remains locked until verification and compliance screening are approved.";
  } else if (sign === "complete") {
    fundMessage = "The fund manager is reviewing your subscription.";
  }

  const steps: JourneyStepView[] = [
    {
      key: "about",
      label: JOURNEY_STEP_LABELS.about,
      state: about,
      message: about === "complete"
        ? "Done."
        : hasProfile
          ? (firstOpen(aboutItems)?.reason ?? "A few details are still needed about who is investing.")
          : "Tell us who is making this investment.",
    },
    {
      key: "verify",
      // Once identity is done and only accreditation remains, name the step for what is actually left.
      label: onlyAccreditation && verify !== "complete" ? "Accreditation" : JOURNEY_STEP_LABELS.verify,
      state: verify,
      message: verify === "complete"
        ? "Verification complete."
        : verify === "locked"
          ? "Available after About You."
          : refresh
            ? "Some verification has expired and needs to be renewed."
            : verify === "action_required"
              ? (onlyAccreditation ? "Identity verified. Confirm your accreditation to continue." : onlyQuestions ? "Identity verified. Answer the eligibility questions to continue." : "Start verification to continue.")
              : onlyAccreditation && verifyOpen.every((item) => item.waitingOn === "harmonious")
                ? "Your identity is verified. Harmonious is reviewing your accreditation."
              : verificationAllowsSigning(requirements)
                ? "Identity approved. Compliance screening is pending; you can continue to Sign."
                : "Verification in progress.",
    },
    {
      key: "sign",
      label: JOURNEY_STEP_LABELS.sign,
      state: sign,
      // Recorded signing evidence takes precedence in wording only. Open items
      // still determine the step state and all existing navigation gates.
      message: (signatureDone || awaitingFund) && investorSignOpen
        ? onlyTaxOpen
          ? "Subscription signed. Your tax form is still required."
          : "Subscription signed. Additional paperwork is still required."
        : sign === "complete"
        ? (awaitingFund ? "You signed. Waiting on the fund's countersignature." : "Documents signed.")
        : sign === "locked"
          ? (about !== "complete" && hasProfile ? "Available after About You and verification." : "Available after verification.")
          : onlyTaxOpen
            ? "Complete your tax form."
            : sign === "in_progress"
              ? (firstOpen(signItems)?.reason ?? "Waiting for signing to finish.")
              : "Review and sign your documents.",
    },
    { key: "fund", label: JOURNEY_STEP_LABELS.fund, state: fund, message: fundMessage },
  ];
  return steps.map((step) => ({ ...step, progressPercent: investorProgressPercent(readiness) }));
}

/** Compatibility input for pure callers; production readers pass their existing canonical result directly. */
export function journeySteps(requirements: RequirementResult[], facts: JourneyFacts): JourneyStepView[] {
  const readiness = computeReadiness({
    requirements,
    stage: facts.stage ?? "",
    fundingStatus: facts.fundingStatus,
    approvedToFundAt: facts.approvedToFundAt ?? (facts.approvedToFund ? "approved" : null),
    acceptedAt: facts.acceptedAt ?? null,
    acceptedAmountCents: facts.acceptedAmountCents ?? null,
    closedAt: facts.closedAt ?? null,
    exceptions: facts.exceptions ?? [],
    priorSubscription: facts.priorSubscription ?? null,
    outsideSubscription: facts.outsideSubscription ?? null,
  });
  return journeyFromReadiness(readiness, requirements, facts);
}

/** The first step the investor can act on or is waiting on. Resume goes here. */
export function nextJourneyStep(steps: JourneyStepView[]): JourneyStep {
  const about = steps.find((s) => s.key === "about");
  const verify = steps.find((s) => s.key === "verify");
  const sign = steps.find((s) => s.key === "sign");
  if (about?.state === "complete" && verify?.state === "in_progress"
    && sign && (sign.state === "action_required" || sign.state === "in_progress")) return "sign";
  const first = steps.find((s) => s.state === "action_required" || s.state === "in_progress");
  return first?.key ?? (steps.every((s) => s.state === "complete") ? "fund" : "about");
}

export function isJourneyStep(v: unknown): v is JourneyStep {
  return typeof v === "string" && (JOURNEY_STEPS as readonly string[]).includes(v);
}

/** A step can be opened only when it is not locked. */
export function openableStep(steps: JourneyStepView[], requested: unknown): JourneyStep {
  if (isJourneyStep(requested)) {
    const s = steps.find((x) => x.key === requested);
    if (s && s.state !== "locked") return requested;
  }
  return nextJourneyStep(steps);
}

/**
 * The investor's "home" summary for one investment, read from the same steps.
 * If nothing is on the investor, say they're caught up and what it waits on.
 */
export type InvestorHomeSummary = {
  progressPercent: number;
  caughtUp: boolean;
  complete: boolean;
  nextAction: string | null;
  nextStep: JourneyStep | null;
  waitingOn: string | null;
};
export function investorHomeSummary(steps: JourneyStepView[], facts: { waitingOnManager?: boolean } = {}): InvestorHomeSummary {
  const total = steps.length || 1;
  const done = steps.filter((s) => s.state === "complete").length;
  const progressPercent = steps[0]?.progressPercent ?? Math.round((done / total) * 100);
  const complete = steps.length > 0 && done === steps.length;
  const action = steps.find((s) => s.state === "action_required");
  if (complete) return { progressPercent: 100, caughtUp: true, complete, nextAction: null, nextStep: null, waitingOn: null };
  if (action) return { progressPercent, caughtUp: false, complete, nextAction: action.message, nextStep: action.key, waitingOn: null };
  return {
    progressPercent, caughtUp: true, complete, nextAction: null, nextStep: null,
    waitingOn: facts.waitingOnManager ? "Waiting for the Fund Manager." : "Waiting for the next step to become available.",
  };
}

/**
 * The investor home card for one investment. The investor's own steps come first:
 * a review elsewhere (for example accreditation) never hides something the
 * investor can already do, such as signing. Same steps as the investment page.
 */
export function investorHomeAction(
  steps: JourneyStepView[],
  readinessNext: { label: string; owner: string | null } | null,
): { nextAction: string | null; waitingOn: string | null } {
  const s = investorHomeSummary(steps);
  // The canonical actionable item wins; a review elsewhere must not hide signing the investor can already do.
  if (readinessNext?.owner === "investor") return { nextAction: readinessNext.label, waitingOn: null };
  if (s.nextAction) return { nextAction: s.nextAction, waitingOn: null };
  return { nextAction: null, waitingOn: s.complete ? null : (readinessNext?.owner ?? null) };
}

// ------------------------------------------------------- offering exemption

/**
 * The offering's configured exemption sets a floor on its requirements.
 * It only ever tightens configuration - it never relaxes it.
 * 506(c): every investor's accreditation must be verified (REG_TYPES).
 */
export function applyExemption(
  req: OfferingRequirements,
  regType: string | null | undefined,
): OfferingRequirements & { exemption: string | null } {
  const exemption = regType ? String(regType) : null;
  if (exemption === "506c") {
    const method = String(req.accreditationMethod ?? "").toLowerCase();
    return {
      ...req,
      exemption,
      accreditationRequired: true,
      accreditationMethod: !accreditationProofRequired(method) ? "verified" : req.accreditationMethod ?? "verified",
    };
  }
  return { ...req, exemption };
}

// --------------------------------------------------------- invitations

/** An invitation only works for the person it was sent to. */
export function invitationRecipientError(invitationEmail: string | null | undefined, userEmail: string | null | undefined): string | null {
  const a = String(invitationEmail ?? "").trim().toLowerCase();
  const b = String(userEmail ?? "").trim().toLowerCase();
  if (!a) return null;
  if (!b || a !== b) return "This invitation was sent to a different email address. Sign in with that address to continue.";
  return null;
}

// ------------------------------------------------------------ signatures

export type SignatureEvidence = {
  provider_completed_at?: string | null;
  provider_status?: string | null;
  cancelled_at?: string | null;
  superseded_by?: string | null;
  offering_document_id?: string | null;
  investment_profile_id?: string | null;
  application_id?: string | null;
};

/**
 * A document counts as signed only with provider completion evidence
 * (written by the verified signing webhook), never from a browser claim.
 */
export function isAuthoritativeSignature(
  s: SignatureEvidence,
  scope: { offeringDocumentIds: string[]; investmentProfileId: string | null; applicationId: string | null },
): boolean {
  if (!s.provider_completed_at) return false;
  if (s.cancelled_at || s.superseded_by) return false;
  if (String(s.provider_status ?? "").toLowerCase() && !["completed", "signed", "done"].includes(String(s.provider_status).toLowerCase())) return false;
  if (s.offering_document_id && !scope.offeringDocumentIds.includes(s.offering_document_id)) return false;
  const byApplication = scope.applicationId && s.application_id === scope.applicationId;
  const byProfile = scope.investmentProfileId && s.investment_profile_id === scope.investmentProfileId && Boolean(s.offering_document_id);
  return Boolean(byApplication || byProfile);
}

// --------------------------------------------------------- manager view

export const MANAGER_INVESTOR_STATUSES = [
  "Invited",
  "Investor action required",
  "Harmonious review",
  "Admitted",
  "Funding required",
  "Funding pending",
  "Funded",
  "Closed",
  "Declined",
] as const;
export type ManagerInvestorStatus = (typeof MANAGER_INVESTOR_STATUSES)[number];

export function managerInvestorStatus(input: {
  stage: string | null;
  fundingStatus?: string | null;
  approvedToFund?: boolean;
  investorReportsSent?: boolean;
  acceptedAt?: string | null;
  /** False when any requirement (details, verification, signing) is still open. Received money never waives it. */
  paperworkComplete?: boolean;
}): ManagerInvestorStatus {
  const stage = String(input.stage ?? "");
  if (!stage) return "Invited";
  if (stage === "declined" || stage === "cancelled") return "Declined";
  if (stage === "closed") return "Closed";
  if (isReconciledFunding(input.fundingStatus) || stage === "funded") {
    return input.paperworkComplete === false ? "Investor action required" : "Funded";
  }
  if (input.approvedToFund || ["approved_to_fund", "awaiting_funds", "accepted"].includes(stage)) {
    if (input.investorReportsSent || ["bank_transaction_detected", "reconciliation_pending", "partially_funded"].includes(String(input.fundingStatus))) {
      return "Funding pending";
    }
    return input.acceptedAt ? "Admitted" : "Funding required";
  }
  if (stage === "harmonious_review") return "Harmonious review";
  return "Investor action required";
}

/** Aggregate verification wording for the investor. No provider detail. */
export function verificationSummary(requirements: RequirementResult[]): "complete" | "in_progress" | "action_required" | "not_started" {
  const v = requirements.filter((r) => journeyStepForRequirement(r.key) === "verify" && r.state !== "not_applicable");
  if (v.length === 0 || v.every((r) => r.state === "valid")) return "complete";
  if (v.some((r) => r.state === "refresh_required")) return "action_required";
  if (v.every((r) => r.state === "missing")) return "not_started";
  if (v.some((r) => r.state === "review_required")) return "in_progress";
  return "action_required";
}

/**
 * Investor-facing progress: the canonical required items, without the automatic
 * "Subscription accepted" milestone (countersignature plus received funds is acceptance).
 */
export function investorProgressPercent(readiness: { items?: { key: string; required?: boolean; status: string }[]; percentComplete: number }): number {
  const items = readiness.items;
  if (!Array.isArray(items)) return readiness.percentComplete;
  const required = items.filter((i) => i.required && i.key !== "acceptance");
  if (!required.length) return readiness.percentComplete;
  return Math.floor((required.filter((i) => i.status === "complete").length / required.length) * 100);
}
