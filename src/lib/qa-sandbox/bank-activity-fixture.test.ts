import { describe, expect, it } from "vitest";
import { createQaBankActivity, handleQaBankActivityCall } from "./bank-activity-fixture";

describe("fictional bank activity", () => {
  it("names a vendor once and reuses the saved spelling", () => {
    const state = createQaBankActivity();
    handleQaBankActivityCall("setTransactionVendorFn", { bankTransactionIds: ["qa-bank-2"], vendor: "Example Law LLP" }, "manager", state);
    const again = handleQaBankActivityCall("setTransactionVendorFn", { bankTransactionIds: ["qa-bank-4"], vendor: " example law llp " }, "manager", state) as { vendor: string };
    expect(again.vendor).toBe("Example Law LLP");
    expect(state.vendors).toEqual(["Example Law LLP", "Fictional Bank"]);
  });
  it("keeps a fund manager's investor pick as a label and never counts money out", () => {
    const state = createQaBankActivity();
    expect(handleQaBankActivityCall("tagTransactionFn", { bankTransactionId: "qa-bank-6", onboardingId: "qa-investor-2", assetLabel: null }, "manager", state)).toMatchObject({ funding: "label_only" });
    expect(handleQaBankActivityCall("tagTransactionFn", { bankTransactionId: "qa-bank-2", onboardingId: "qa-investor-2", assetLabel: null }, "staff", state)).toMatchObject({ funding: "label_only" });
    expect(handleQaBankActivityCall("tagTransactionFn", { bankTransactionId: "qa-bank-6", onboardingId: "qa-investor-2", assetLabel: null }, "staff", state)).toMatchObject({ funding: "counted" });
    expect(() => handleQaBankActivityCall("tagTransactionFn", { bankTransactionId: "qa-bank-6", onboardingId: "qa-investor-1", assetLabel: null }, "staff", state)).toThrow(/already counts/);
  });
  it("refuses categories outside the list and lines outside the fund", () => {
    const state = createQaBankActivity();
    expect(() => handleQaBankActivityCall("categorizeTransactionsFn", { bankTransactionIds: ["qa-bank-2"], category: "Made up" }, "staff", state)).toThrow(/Pick a category/);
    expect(() => handleQaBankActivityCall("setTransactionVendorFn", { bankTransactionIds: ["other"], vendor: "X" }, "staff", state)).toThrow(/not in this fund/);
  });
});
