import { describe, expect, it } from "vitest";
import { createQaInvestorChanges, handleQaInvestorChangeCall, QA_CHANGE_INVESTOR_ID } from "./investor-changes-fixture";

describe("fictional transfer verification", () => {
  it("refuses an unverified new holder, retains amounts, and permits approval only after verification", () => {
    const state = createQaInvestorChanges();
    const created = handleQaInvestorChangeCall("requestTransferFn", {
      fromOnboardingId: QA_CHANGE_INVESTOR_ID, kind: "partial", commitmentCents: 10_000_000,
      effectiveDate: "2026-12-23", reason: "Move to family trust", detailsMode: "entered",
      details: { type: "trust", legalName: "Example Family Trust", firstName: "Riley", lastName: "Sample", email: "riley@example.com" },
    }, "staff", state) as { id: string; toOnboardingId: string };
    const before = state.investors.map((i) => [i.commitmentCents, i.fundedCents]);
    const approve = () => handleQaInvestorChangeCall("decideTransferFn", { id: created.id, decision: "approve" }, "manager", state);
    expect(approve).toThrow(/identity check and screening must be approved/);
    expect(state.investors.map((i) => [i.commitmentCents, i.fundedCents])).toEqual(before);
    expect(state.transfers[0]?.status).toBe("requested");
    expect(state.transfers[0]?.decidedAt).toBeNull();
    const holder = state.investors.find((i) => i.onboardingId === created.toOnboardingId);
    if (!holder) throw new Error("Missing fictional holder");
    holder.verified = true;
    expect(approve()).toMatchObject({ status: "completed" });
    expect(holder.commitmentCents).toBe(10_000_000);
    expect(holder.fundedCents).toBe(4_000_000);
  });
});