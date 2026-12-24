import { describe, expect, it } from "vitest";
import { bankReceiptAllocations, singleReceiptInvestor } from "./bank-receipt-allocations";

describe("bank receipt allocations", () => {
  it("keeps one bank wire split across several investors without adding a second receipt", () => {
    const allocations = bankReceiptAllocations([
      { onboarding_id: "jason", detail: { amountCents: 1_000_000 } },
      { onboarding_id: "jill", detail: { amountCents: 5_000_000 } },
      { onboarding_id: "kyle", detail: { amountCents: 1_000_000 } },
    ]);
    expect(allocations).toEqual([
      { onboardingId: "jason", amountCents: 1_000_000 },
      { onboardingId: "jill", amountCents: 5_000_000 },
      { onboardingId: "kyle", amountCents: 1_000_000 },
    ]);
    expect(allocations.reduce((sum, item) => sum + item.amountCents, 0)).toBe(7_000_000);
    expect(singleReceiptInvestor(allocations)).toBeNull();
  });

  it("keeps the existing single-investor behavior", () => {
    const allocations = bankReceiptAllocations([{ onboarding_id: "jill", detail: { amountCents: 5_000_000 } }]);
    expect(singleReceiptInvestor(allocations)).toBe("jill");
  });
});
