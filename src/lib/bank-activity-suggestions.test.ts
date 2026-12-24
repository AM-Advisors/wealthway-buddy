import { describe, expect, it } from "vitest";
import { bankAssignmentSuggestions, unfinishedBankMatches, suggestionFingerprint, validateSuggestionApproval, unambiguousSuggestionValues, suggestedVendor, type BankActivityRow } from "./bank-activity-model";
const row = (id: string, extra: Partial<BankActivityRow> = {}): BankActivityRow => ({ id, posted_on: "2026-01-01", amount_cents: 1000, direction: "out", name: "Same bank description 009", ...extra });
const target = row("target");
const source = row("source", { tag: { vendor_name: "Example Bank", onboarding_id: "investor-1", asset_label: "Example Asset" }, books: { category: "Wire transfer fee" } });
const approval = (values: { vendor?: string; investor?: string; asset?: string; category?: string }) => ({ id: target.id, fingerprint: suggestionFingerprint(target), values });
describe("reviewed bank assignments", () => {
  it("offers matching unfinished lines after saving a related name, even when amounts differ", () => {
    const saved = row("saved", { tag: { vendor_name: "Example Vendor" } });
    expect(unfinishedBankMatches(saved, [saved, row("unfinished", { name: " SAME BANK  DESCRIPTION 009 ", amount_cents: 4000 }), row("assigned", { tag: { asset_label: "Existing Asset" } }), row("counted", { countedOnboardingId: "investor-1" }), row("other-description", { name: "Different 009" }), row("opposite", { direction: "in" })]).map((item) => item.id)).toEqual(["unfinished"]);
  });
  it("does not offer completion from an unassigned or conflicting saved line", () => {
    expect(unfinishedBankMatches(target, [row("unfinished")])).toEqual([]);
    expect(unfinishedBankMatches(source, [row("unfinished")])).toEqual([]);
  });
  it("offers investor and asset completion for individual review without changing existing records", () => {
    for (const tag of [{ onboarding_id: "investor-1" }, { asset_label: "Example Asset" }]) {
      const saved = row("saved", { tag });
      expect(unfinishedBankMatches(saved, [target])).toEqual([target]);
      expect(target.tag).toBeUndefined();
    }
  });
  it("suggests all four blank fields from saved exact matches", () => {
    expect(bankAssignmentSuggestions(target, [source]).map((item) => item.field)).toEqual(["vendor", "category", "investor", "asset"]);
  });
  it("normalizes capitalization and whitespace only", () => {
    expect(bankAssignmentSuggestions(row("t", { name: " SAME  BANK DESCRIPTION 009 " }), [source])).toHaveLength(4);
    expect(bankAssignmentSuggestions(row("t", { name: "Same bank description 010" }), [source])).toEqual([]);
  });
  it("does not truncate long descriptions and conflate different references", () => {
    const prefix = "A long bank description ".repeat(4);
    expect(bankAssignmentSuggestions(row("t", { name: prefix + "001" }), [row("s", { name: prefix + "002", tag: { vendor_name: "Wrong" } })])).toEqual([]);
  });
  it("never suggests from the opposite money direction", () => expect(bankAssignmentSuggestions(target, [row("s", { ...source, id: "s", direction: "in" })])).toEqual([]));
  it("never proposes replacing saved fields", () => expect(bankAssignmentSuggestions(source, [row("different", { ...source, id: "different" })])).toEqual([]));
  it("keeps conflicting values with their evidence rather than choosing the first", () => {
    const other = row("other", { tag: { vendor_name: "Another Bank" } });
    expect(bankAssignmentSuggestions(target, [source, other]).find((item) => item.field === "vendor")?.choices.map((choice) => choice.value)).toEqual(["Another Bank", "Example Bank"]);
    expect(suggestedVendor(target, [source, other])).toBeNull();
  });
  it("retains source dates and amounts", () => expect(bankAssignmentSuggestions(target, [source])[0]?.choices[0]?.sources[0]).toMatchObject({ id: "source", date: "2026-01-01", amountCents: 1000 }));
  it("refuses stale current values", () => expect(validateSuggestionApproval(row("target", { tag: { vendor_name: "Already saved" } }), [source], approval({ vendor: "Example Bank" }))).toMatch(/line changed/));
  it("refuses removed or changed source suggestions", () => expect(validateSuggestionApproval(target, [], approval({ vendor: "Example Bank" }))).toMatch(/match changed/));
  it("requires explicit selection", () => expect(validateSuggestionApproval(target, [source], approval({}))).toMatch(/Choose/));
  it("allows reviewed category and vendor across selected lines", () => expect(validateSuggestionApproval(target, [source], approval({ vendor: "Example Bank", category: "Wire transfer fee" }))).toBeNull());
  it("allows a selected investor or asset match with the same evidence checks", () => {
    expect(validateSuggestionApproval(target, [source], approval({ asset: "Example Asset" }))).toBeNull();
    expect(validateSuggestionApproval(target, [source], approval({ investor: "investor-2" }))).toMatch(/match changed/);
  });
  it("still allows only one related choice on a line", () => expect(validateSuggestionApproval(target, [source], approval({ investor: "investor-1", asset: "Example Asset" }))).toMatch(/Choose one/));
  it("select all takes only single answers and leaves competing matches for a deliberate choice", () => {
    const review = (candidates: BankActivityRow[]) => ({ row: target, fingerprint: suggestionFingerprint(target), suggestions: bankAssignmentSuggestions(target, candidates) });
    expect(unambiguousSuggestionValues(review([row("s", { tag: { onboarding_id: "investor-1" }, books: { category: "Capital contribution" } })]))).toEqual({ category: "Capital contribution", investor: "investor-1" });
    expect(unambiguousSuggestionValues(review([source]))).toEqual({ category: "Wire transfer fee" });
    expect(unambiguousSuggestionValues(review([row("a", { tag: { onboarding_id: "investor-1" } }), row("b", { tag: { onboarding_id: "investor-2" } })]))).toEqual({});
  });
  it("allows deliberate individual investor approval", () => expect(validateSuggestionApproval(target, [source], approval({ investor: "investor-1" }))).toBeNull());
  it("does not mistake a vendor label for an asset", () => expect(bankAssignmentSuggestions(target, [row("s", { tag: { vendor_name: "Same", asset_label: "Same" } })]).map((item) => item.field)).toEqual(["vendor"]));
});
