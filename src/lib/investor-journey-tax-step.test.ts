import { describe, expect, it } from "vitest";
import { investorHomeAction, journeySteps, openableStep, verificationSummary } from "./investor-journey-model";

const r = (key: string, state: string) => ({ key, state, label: key }) as any;
const reqs = [
  r("account", "valid"), r("investment_profile", "valid"), r("investment_amount", "valid"),
  r("identity_verification", "valid"), r("aml", "valid"), r("eligibility", "valid"),
  r("tax_documentation", "missing"), r("subscription_questionnaire", "missing"),
  r("subscription_documents", "missing"), r("signature", "missing"), r("funding", "missing"),
];

describe("cleared investor with tax questions still open", () => {
  it("completes Verification once identity and screening are clear", () => {
    expect(verificationSummary(reqs)).toBe("complete");
  });
  it("opens Sign so the tax questions can be answered", () => {
    const steps = journeySteps(reqs, { approvedToFund: false, fundingStatus: null } as any);
    expect(steps.find((s: any) => s.key === "sign")?.state).toBe("action_required");
  });
  it("keeps the next action aligned with Sign when only tax remains", () => {
    const signed = reqs.map((requirement: any) =>
      ["subscription_questionnaire", "subscription_documents", "signature"].includes(requirement.key)
        ? { ...requirement, state: "valid" }
        : requirement,
    );
    const steps = journeySteps(signed, { approvedToFund: false, fundingStatus: null } as any);
    const sign = steps.find((step) => step.key === "sign");
    expect(sign?.state).toBe("action_required");
    expect(investorHomeAction(steps, null).nextAction).toBe(sign?.message);
  });
  it("acknowledges a signed subscription without unlocking missing verification", () => {
    const signed = reqs.map((requirement: any) => ({
      ...requirement,
      state: ["signature", "subscription_documents", "subscription_questionnaire"].includes(requirement.key)
        ? "valid"
        : ["identity_verification", "aml"].includes(requirement.key) ? "missing" : requirement.state,
    }));
    const steps = journeySteps(signed, { stage: "funded", approvedToFund: false, fundingStatus: "funded", investorReportsSent: false });
    expect(steps.find((step) => step.key === "sign")).toMatchObject({
      state: "locked", message: "Subscription signed. Your tax form is still required.",
    });
    expect(openableStep(steps, "sign")).not.toBe("sign");
    expect(steps.find((step) => step.key === "fund")?.message).toBe("Received. Your paperwork is still required before your investment is complete.");
  });
  it("does not ask for a subscription signature again when other paperwork remains", () => {
    const signed = reqs.map((requirement: any) => requirement.key === "signature"
      ? { ...requirement, state: "valid" } : requirement);
    const steps = journeySteps(signed, { stage: "signature", approvedToFund: false, fundingStatus: null, investorReportsSent: false });
    expect(steps.find((step) => step.key === "sign")).toMatchObject({
      state: "action_required", message: "Subscription signed. Additional paperwork is still required.",
    });
  });
});
