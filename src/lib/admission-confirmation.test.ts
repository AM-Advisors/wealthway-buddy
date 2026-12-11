import { describe, expect, it } from "vitest";
import { canCloseInvestment, canConfirmAdmission, type ClosingGateInput, type RequirementResult } from "./investor-onboarding-model";

const signed: RequirementResult = { key: "signature", label: "Subscription signature", state: "valid", reason: "Signed" };
const ready: ClosingGateInput = {
  stage: "funded", requirements: [signed], approvedToFundAt: null,
  openBlockingExceptions: 0, fundingStatus: "funded", fundingReconciled: true,
  acceptedAt: null, acceptedAmountCents: 10_000_000,
};

describe("explicit admission confirmation preflight", () => {
  it("allows one confirmation of a funded $100,000 investment with completed signatures", () => {
    expect(canConfirmAdmission(ready).allowed).toBe(true);
    expect(canCloseInvestment(ready).allowed).toBe(false);
    expect(ready.acceptedAt).toBeNull();
  });
  it("does not require a nonexistent fund countersignature for investor-only documents", () => {
    expect(canConfirmAdmission({ ...ready, requirements: [{ ...signed, awaitingCountersign: false }] }).allowed).toBe(true);
  });
  it("refuses a required countersignature still pending", () => {
    expect(canConfirmAdmission({ ...ready, requirements: [{ ...signed, state: "missing", awaitingCountersign: true }] }).allowed).toBe(false);
  });
  it("refuses an outstanding identity check", () => {
    expect(canConfirmAdmission({ ...ready, requirements: [{ ...signed, key: "identity_verification", state: "review_required" }] }).allowed).toBe(false);
  });
  it("refuses an outstanding accreditation review", () => {
    expect(canConfirmAdmission({ ...ready, requirements: [{ ...signed, key: "accreditation", state: "review_required" }] }).allowed).toBe(false);
  });
  it("refuses unreconciled money", () => {
    expect(canConfirmAdmission({ ...ready, fundingReconciled: false }).allowed).toBe(false);
  });
  it("refuses an investor-reported payment", () => {
    expect(canConfirmAdmission({ ...ready, fundingStatus: "investor_reports_sent" }).allowed).toBe(false);
  });
  it("refuses a missing below-minimum side letter", () => {
    expect(canConfirmAdmission({ ...ready, minimumSideLetterMissing: true }).allowed).toBe(false);
  });
  it("refuses blocking issues", () => {
    expect(canConfirmAdmission({ ...ready, openBlockingExceptions: 1 }).allowed).toBe(false);
  });
  it("refuses a zero subscription amount", () => {
    expect(canConfirmAdmission({ ...ready, acceptedAmountCents: 0 }).allowed).toBe(false);
  });
  it.each(["started", "signature", "declined", "cancelled", "closed"] as const)("refuses admission from %s", stage => {
    expect(canConfirmAdmission({ ...ready, stage }).allowed).toBe(false);
  });
});