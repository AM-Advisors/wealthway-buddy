import { describe, expect, it } from "vitest";
import { createQaBankActivity, handleQaBankActivityCall } from "./bank-activity-fixture";

describe("fictional bank activity", () => {
  it("saves a selected fund manager on a fee line without changing its category, amount or funding", () => {
    const state = createQaBankActivity();
    const line = state.transactions.find((row) => row.id === "qa-management-fee")!;
    handleQaBankActivityCall("assignBankLineFn", { bankTransactionId: line.id, investor: null, asset: null, vendor: "Casey Example" }, "manager", state);
    expect(line).toMatchObject({ amount_cents: -150000, books: { category: "Management fee" }, tag: { vendor_name: "Casey Example", onboarding_id: null, asset_label: null }, countedOnboardingId: null });
  });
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

describe("fictional reviewed matching suggestions", () => {
  it("discovers other unfinished lines without assigning them until approved", () => {
    const state = createQaBankActivity();
    expect(handleQaBankActivityCall("bankCompletionMatchesFn", { sourceId: "qa-bank-1" }, "staff", state)).toEqual({ ids: ["qa-bank-4"], total: 1 });
    expect(state.transactions.find((row) => row.id === "qa-bank-4")?.tag).toBeNull();
  });
  it("reviews and approves vendor and category without counting funding", () => {
    const state = createQaBankActivity();
    const review = handleQaBankActivityCall("bankSuggestionsFn", { ids: ["qa-bank-4"] }, "staff", state) as { fingerprint: string }[];
    expect(handleQaBankActivityCall("approveBankSuggestionsFn", { bulk: true, approvals: [{ id: "qa-bank-4", fingerprint: review[0]!.fingerprint, values: { vendor: "Fictional Bank", category: "Wire transfer fee" } }] }, "staff", state)).toMatchObject({ outcomes: [{ saved: true, funding: "label_only" }] });
    expect(state.transactions.find((item) => item.id === "qa-bank-4")).toMatchObject({ tag: { vendor_name: "Fictional Bank" }, books: { category: "Wire transfer fee" }, countedOnboardingId: null });
  });
  it("individual investor approval stays a manager label", () => {
    const state = createQaBankActivity();
    const review = handleQaBankActivityCall("bankSuggestionsFn", { ids: ["qa-bank-7"] }, "manager", state) as { fingerprint: string }[];
    expect(handleQaBankActivityCall("approveBankSuggestionsFn", { bulk: false, approvals: [{ id: "qa-bank-7", fingerprint: review[0]!.fingerprint, values: { investor: "qa-investor-1" } }] }, "manager", state)).toMatchObject({ outcomes: [{ funding: "label_only" }] });
    expect(state.transactions.find((item) => item.id === "qa-bank-7")?.countedOnboardingId).toBeNull();
  });
});
