import { describe, it, expect } from "vitest";
import { actionText, waitingDetail } from "./readiness-presentation";
import { computeReadiness } from "./investment-readiness";
import { determineOnboardingRequirements } from "./investor-onboarding-model";
const q = { key: "subscription_questionnaire", status: "complete" };
describe("waiting detail", () => {
  it("tax questions after submitted questionnaire say questionnaire is complete", () => {
    const i = { key: "tax_classification", status: "needs_investor", action: "Complete tax questions" };
    expect(actionText(i, [q, i])).toBe("Confirm tax status on the tax form");
    expect(waitingDetail(i, [q, i])).toMatch(/^Questionnaire is complete/);
  });
  it("prepare documents waits on tax form", () => {
    const i = { key: "signature_docs", status: "needs_harmonious", action: "Prepare subscription documents" };
    expect(waitingDetail(i, [i])).toBe("Prepares automatically once the tax form is signed");
  });
  it("complete items have no detail", () => {
    expect(waitingDetail({ key: "funding", status: "complete" }, [])).toBeNull();
  });
  it("couple accounts show other-person and consent wording instead of owners and signers", () => {
    const offering = { accreditationRequired: false, kycRequired: true, kybRequired: true, amlRequired: true, taxDocumentRequired: false, subscriptionQuestionnaireRequired: false } as any;
    const person = { personId: "p1", kycStatus: "verified", amlStatus: "clear" };
    const itemFor = (profile: Record<string, unknown>) => {
      const requirements = determineOnboardingRequirements({ offering, person, profile: { profileId: "pr", profileType: "joint", ...profile }, subscription: {}, nowIso: new Date().toISOString() });
      return computeReadiness({ requirements, stage: "onboarding", fundingStatus: null, approvedToFundAt: null, acceptedAt: null, acceptedAmountCents: null, closedAt: null, exceptions: [] }).items.find((i) => i.key === "beneficial_owners")!;
    };
    const missingOther = itemFor({ coupleMode: "one_acts", relatedPeople: [] });
    expect(missingOther.label).toBe("Other person & consent");
    expect(actionText(missingOther)).toBe("Add the other person on this investment");
    expect(waitingDetail(missingOther)).toBe("Add the other person on this investment");

    const missingConsent = itemFor({ coupleMode: "one_acts", relatedPeople: [{ role: "joint_owner", personId: "p2", kycStatus: "pending" }], jointConsentSigned: false });
    expect(actionText(missingConsent)).toBe("Get the other person's consent");
    expect(waitingDetail(missingConsent)).toBe("The other person still needs to sign their consent");

    const missingId = itemFor({ coupleMode: "both", relatedPeople: [{ role: "joint_owner", personId: "p2", kycStatus: "pending" }] });
    expect(missingId.label).toBe("Other person");
    expect(actionText(missingId)).toBe("Complete the other person's identity check");
    expect(waitingDetail(missingId)).toBe("The other person still needs to verify their identity");

    const entityItem = itemFor({ profileType: "llc", kybStatus: "verified", relatedPeople: [] });
    expect(entityItem.label).toBe("Owners and signers");
    expect(actionText(entityItem)).toBe("Provide owners and signers");
    expect(waitingDetail(entityItem)).toBe("Owners and signers not listed yet");
  });
});
