import { describe, expect, it } from "vitest";

import { computeReadiness } from "./investment-readiness";
import { journeyFromReadiness, journeySteps, investorHomeAction, investorProgressPercent, type JourneyFacts } from "./investor-journey-model";
import { checklistSteps, nextItem, onboardingChecklist } from "./onboarding-checklist";
import type { RequirementResult } from "./investor-onboarding-model";

const requirement = (key: RequirementResult["key"], state: RequirementResult["state"]): RequirementResult => ({ key, label: key, state });
const facts: JourneyFacts = {
  stage: "harmonious_review",
  approvedToFund: false,
  fundingStatus: "not_funded",
  investorReportsSent: false,
};

function readinessFor(requirements: RequirementResult[]) {
  return computeReadiness({
    requirements,
    stage: facts.stage,
    fundingStatus: facts.fundingStatus,
    approvedToFundAt: null,
    acceptedAt: null,
    acceptedAmountCents: null,
    closedAt: null,
    exceptions: [],
  });
}

const signedRequirements = (taxState: RequirementResult["state"] = "valid"): RequirementResult[] => [
  requirement("account", "valid"),
  requirement("investment_profile", "valid"),
  requirement("investment_amount", "valid"),
  requirement("identity_verification", "valid"),
  requirement("aml", "valid"),
  requirement("eligibility", "valid"),
  requirement("tax_documentation", taxState),
  requirement("subscription_questionnaire", "valid"),
  requirement("subscription_documents", "valid"),
  requirement("signature", "valid"),
  requirement("funding", "missing"),
];

describe("one readiness result for investor and Operations", () => {
  it("keeps signed documents complete while approval and capital remain open", () => {
    const readiness = readinessFor(signedRequirements());
    const checklist = onboardingChecklist(readiness.items);
    const journey = journeyFromReadiness(readiness, signedRequirements(), facts);
    const home = investorHomeAction(journey, readiness.nextAction);

    expect(checklist.find((item) => item.key === "signature")?.state).toBe("done");
    expect(checklistSteps(checklist).find((step) => step.step === "sign")?.state).toBe("done");
    expect(checklist.find((item) => item.key === "approved_to_fund")?.waitingOn).toBe("manager");
    expect(nextItem(checklist)?.key).toBe("approved_to_fund");
    expect(checklist.find((item) => item.key === "funding")).toMatchObject({ state: "waiting", status: "not_started", waitingOn: null });
    expect(journey.find((step) => step.key === "sign")?.state).toBe("complete");
    expect(journey.find((step) => step.key === "fund")?.state).toBe("locked");
    expect(home).toEqual({ nextAction: null, waitingOn: readiness.nextAction?.owner });
    expect(journeySteps(signedRequirements(), facts)).toEqual(journey);
  });

  it("does not confuse released wiring instructions with subscription acceptance", () => {
    const requirements = signedRequirements();
    const approvedFacts: JourneyFacts = { ...facts, stage: "approved_to_fund", approvedToFund: true, fundingUnlocked: true };
    const readiness = computeReadiness({
      requirements,
      stage: approvedFacts.stage,
      fundingStatus: "not_funded",
      approvedToFundAt: "2026-12-02T17:00:00Z",
      acceptedAt: null,
      acceptedAmountCents: null,
      closedAt: null,
      exceptions: [],
    });
    const fund = journeyFromReadiness(readiness, requirements, approvedFacts).find((step) => step.key === "fund");
    expect(fund?.state).toBe("action_required");
    expect(fund?.message).toBe("Wiring instructions are available. You can now view them securely.");
    expect(fund?.message).not.toMatch(/accepted/i);

    const acceptedReadiness = computeReadiness({
      requirements,
      stage: "accepted",
      fundingStatus: "not_funded",
      approvedToFundAt: "2026-12-02T17:00:00Z",
      acceptedAt: "2026-12-02T17:05:00Z",
      acceptedAmountCents: 50_000,
      closedAt: null,
      exceptions: [],
    });
    const acceptedFund = journeyFromReadiness(acceptedReadiness, requirements, { ...approvedFacts, stage: "accepted", acceptedAt: "2026-12-02T17:05:00Z" }).find((step) => step.key === "fund");
    expect(acceptedFund?.message).toBe("Your subscription has been accepted. You can now view secure wiring instructions.");
  });

  it("uses the canonical next investor action and item-based progress", () => {
    const requirements = signedRequirements("missing");
    const readiness = readinessFor(requirements);
    const journey = journeyFromReadiness(readiness, requirements, facts);
    const home = investorHomeAction(journey, readiness.nextAction);

    expect(readiness.nextAction?.owner).toBe("investor");
    expect(journey.find((step) => step.key === "sign")?.state).toBe("action_required");
    expect(home.nextAction).toBe(journey.find((step) => step.key === "sign")?.message);
    expect(journey.every((step) => step.progressPercent === investorProgressPercent(readiness))).toBe(true);
    expect(investorProgressPercent({ percentComplete: 50, items: [{ key: "a", required: true, status: "complete" }, { key: "acceptance", required: true, status: "not_started" }] })).toBe(100);
  });
});
