import { describe, expect, it } from "vitest";
import { bankAssignmentCount, bankAssignmentFromTag, bankAssignmentProblem, emptyBankAssignment } from "./bank-line-assignment";
import { filterBankActivity, normalizeBankActivityView, sortBankActivity, validateSuggestionApproval, suggestionFingerprint, type BankActivityRow } from "./bank-activity-model";
import { createQaBankActivity, handleQaBankActivityCall } from "./qa-sandbox/bank-activity-fixture";
const assignment = emptyBankAssignment;
describe("single bank-line assignment", () => {
  it("allows vendor, investor, asset and unassigned independently", () => {
    for (const choice of [assignment(), { ...assignment(), vendor: "Vendor" }, { ...assignment(), investor: "investor" }, { ...assignment(), asset: "asset", label: "Asset" }]) expect(bankAssignmentProblem(choice)).toBeNull();
  });
  it("rejects several assignments including investor plus vendor", () => {
    expect(bankAssignmentProblem({ ...assignment(), investor: "Investor", vendor: "Vendor" })).toMatch(/Choose one/);
    expect(bankAssignmentProblem({ ...assignment(), label: "Asset", vendor: "Vendor" })).toMatch(/Choose one/);
  });
  it("recognizes legacy conflicts but not the old vendor-copy label", () => {
    expect(bankAssignmentCount(bankAssignmentFromTag({ onboarding_id: "i", vendor_name: "v" }))).toBe(2);
    expect(bankAssignmentCount(bankAssignmentFromTag({ asset_label: "v", vendor_name: "v" }))).toBe(1);
  });
  it("blocks clearing or replacing a counted investor", () => {
    expect(bankAssignmentProblem(assignment(), "i")).toMatch(/already counts/);
    expect(bankAssignmentProblem({ ...assignment(), vendor: "Vendor" }, "i")).toMatch(/already counts/);
    expect(bankAssignmentProblem({ ...assignment(), investor: "i" }, "i")).toBeNull();
  });
  it("shows only older conflicts in the review list", () => {
    const qa = createQaBankActivity();
    expect(filterBankActivity(qa.transactions, normalizeBankActivityView({ show: "conflicts" }), () => null).map((r) => r.id)).toEqual(["qa-conflict"]);
  });
  it("sorts the combined assignment across all three types", () => {
    const rows: BankActivityRow[] = [{ id: "v", posted_on: "", amount_cents: 1, tag: { vendor_name: "Zulu" } }, { id: "i", posted_on: "", amount_cents: 1, tag: { onboarding_id: "i" } }, { id: "a", posted_on: "", amount_cents: 1, tag: { asset_label: "Bravo" } }];
    expect(sortBankActivity(rows, "assignment", "asc", () => "Alpha").map((r) => r.id)).toEqual(["i", "a", "v"]);
  });
  it("switching asset to vendor clears the asset without rewriting the bank line", () => {
    const qa = createQaBankActivity(); const row = qa.transactions.find((r) => r.id === "qa-bank-5")!;
    const original = { amount: row.amount_cents, name: row.name, category: row.books?.category };
    handleQaBankActivityCall("assignBankLineFn", { bankTransactionId: row.id, investor: null, asset: null, vendor: "New vendor", expected: bankAssignmentFromTag(row.tag) }, "staff", qa);
    expect(row.tag).toEqual({ onboarding_id: null, asset_label: null, vendor_name: "New vendor" });
    expect({ amount: row.amount_cents, name: row.name, category: row.books?.category }).toEqual(original);
  });
  it("bulk vendor changes leave investor and asset rows untouched", () => {
    const qa = createQaBankActivity();
    expect(handleQaBankActivityCall("setTransactionVendorFn", { bankTransactionIds: ["qa-bank-1", "qa-bank-3", "qa-bank-5"], vendor: "Vendor" }, "staff", qa)).toMatchObject({ count: 1, skipped: 2 });
  });
  it("stale assignments are refused", () => {
    const qa = createQaBankActivity();
    expect(() => handleQaBankActivityCall("assignBankLineFn", { bankTransactionId: "qa-bank-1", investor: null, asset: null, vendor: "Changed", expected: assignment() }, "staff", qa)).toThrow(/line changed/);
  });
  it("suggestion approval rejects two assignment choices", () => {
    const row: BankActivityRow = { id: "x", posted_on: "", amount_cents: 1 };
    expect(validateSuggestionApproval(row, [], { id: row.id, fingerprint: suggestionFingerprint(row), values: { investor: "i", vendor: "v" } }, false)).toMatch(/Choose one/);
  });
});
