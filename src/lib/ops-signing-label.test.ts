import { describe, expect, it } from "vitest";
import { onboardingSigningLabel } from "@/lib/investment-lifecycle";
import { groupStalled } from "@/lib/stalled-investors-model";

describe("Operations signing wording matches fund manager lists", () => {
  it("unsigned investor at signing", () => expect(onboardingSigningLabel("signature", false)).toBe("Waiting on investor signature"));
  it("signed investor at signing does not infer the missing party", () => expect(onboardingSigningLabel("signature", true)).toBe("Investor signed: subscription review pending"));
  it("fund review stage alone does not establish either signature", () => expect(onboardingSigningLabel("harmonious_review", false)).toBe("Subscription review pending"));
  it("other stages untouched", () => expect(onboardingSigningLabel("verification", false)).toBeNull());
  it("stuck report separates signed from unsigned", () => {
    const base = { offering_id: "f", stage: "signature", last_activity_at: "2026-01-01", removed_at: null, merged_into_onboarding_id: null, is_test_investor: false };
    const g = groupStalled([{ ...base, id: "a" }, { ...base, id: "b", executed_snapshot: {} }], new Date("2026-02-01"));
    expect(g.map((x) => x.label).sort()).toEqual(["Investor signed: subscription review pending", "Waiting on investor signature"]);
  });
  it("names the recorded funding action for an outside copy", () => expect(onboardingSigningLabel("harmonious_review", false, { outsideSigned: true, nextAction: "Fund manager: approve subscription" })).toBe("Signed copy on file · Awaiting fund manager approval to send funds"));
  it("does not claim every outside copy needs funding approval", () => expect(onboardingSigningLabel("harmonious_review", false, { outsideSigned: true })).toBe("Signed copy on file"));
  it("shows recorded funding approval without claiming full execution", () => expect(onboardingSigningLabel("harmonious_review", true, { outsideSigned: true, approvedToFund: true })).toBe("Signed copy on file · Funding approval recorded"));
  it("shows countersignature only from a current signature requirement", () => expect(onboardingSigningLabel("harmonious_review", true, { countersignPending: true })).toBe("Investor signed: awaiting fund countersignature"));
  it("keeps other outstanding requirements visible for an outside copy", () => expect(onboardingSigningLabel("signature", true, { outsideSigned: true, nextAction: "Review tax form" })).toBe("Signed copy on file · Review tax form"));
});
