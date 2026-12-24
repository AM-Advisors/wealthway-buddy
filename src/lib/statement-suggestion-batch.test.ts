import { describe, expect, it } from "vitest";
import { statementSuggestionSave, unambiguousStatementPick } from "./statement-suggestion-batch";
import type { NamedStatementLine, StatementNameSuggestion } from "./statement-name-suggestions";

const line = (extra: Partial<NamedStatementLine> = {}): NamedStatementLine => ({ id: "line-1", description: "Wire from Example Investor", direction: "in", posted_on: "2026-01-01", amount_cents: 5000, ...extra });
const s = (kind: StatementNameSuggestion["kind"], value: string): StatementNameSuggestion => ({ kind, value, label: value, evidence: "" });

describe("saving selected statement suggestions", () => {
  it("saves a chosen investor and category on one line with the assignment it expects to replace", () => {
    expect(statementSuggestionSave(line(), { category: s("category", "Capital contribution"), related: s("investor", "inv-1") })).toEqual({
      lineId: "line-1", category: "Capital contribution", skip: false, assignmentChanged: true,
      expectedAssignment: { investor: null, asset: null, vendor: null }, onboardingId: "inv-1", assetId: null, vendor: null,
    });
  });
  it("sends exactly one Related to choice for an asset", () => {
    expect(statementSuggestionSave(line({ direction: "out" }), { related: s("asset", "asset-1") })).toMatchObject({ onboardingId: null, assetId: "asset-1", vendor: null, assignmentChanged: true });
  });
  it("keeps the saved Related to when only a category is chosen", () => {
    const save = statementSuggestionSave(line({ matched_vendor: "Example Vendor" }), { category: s("category", "Legal fees") });
    expect(save).toEqual({ lineId: "line-1", category: "Legal fees", onboardingId: null, assetId: null, vendor: "Example Vendor", skip: false });
  });
  it("labels a fund manager choice as a management fee", () => {
    expect(statementSuggestionSave(line({ direction: "out" }), { related: s("manager", "Example Manager") })).toMatchObject({ category: "Management fee", vendor: "Example Manager" });
  });
  it("keeps a wire fee as a wire transfer fee whatever was picked", () => {
    expect(statementSuggestionSave(line({ description: "WIRE OUT FEE", direction: "out" }), { related: s("vendor", "Example Bank") })).toMatchObject({ category: "Wire transfer fee", vendor: "Example Bank" });
  });
  it("saves nothing for a line with nothing chosen or a mismatched choice", () => {
    expect(statementSuggestionSave(line(), {})).toBeNull();
    expect(statementSuggestionSave(line(), { related: s("category", "Legal fees") })).toBeNull();
  });
  it("select all leaves competing names for a deliberate choice", () => {
    expect(unambiguousStatementPick([s("category", "Capital contribution"), s("investor", "inv-1")])).toEqual({ category: s("category", "Capital contribution"), related: s("investor", "inv-1") });
    expect(unambiguousStatementPick([s("category", "Capital contribution"), s("investor", "inv-1"), s("investor", "inv-2")])).toEqual({ category: s("category", "Capital contribution") });
    expect(unambiguousStatementPick([s("vendor", "A"), s("asset", "B")])).toEqual({});
  });
});
