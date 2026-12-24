import { describe, expect, it } from "vitest";
import { statementNameSuggestions, type NamedStatementLine } from "./statement-name-suggestions";
const line: NamedStatementLine = { id: "target", description: "WIRE IN EXAMPLE INVESTOR ONE", direction: "in", posted_on: "2026-01-01", amount_cents: 10000 };
const names = { vendors: ["Harmonious LLC"], managers: ["Casey Example"], investors: [{ id: "one", name: "Example Investor One" }], assets: [{ id: "asset", name: "Example Holdings" }] };
describe("Statement review name suggestions", () => {
  it.each(["Wire Fee", "Wire in fee", "Wire out fee"])("associates %s to the source bank, not names in the description", (description) => {
    const suggestions = statementNameSuggestions({ ...line, description: `${description} Example Investor One` }, { ...names, bankName: "Texas Capital Bank" }, []);
    expect(suggestions).toContainEqual(expect.objectContaining({ kind: "category", value: "Wire transfer fee" }));
    expect(suggestions.filter((item) => item.kind !== "category")).toEqual([expect.objectContaining({ kind: "vendor", value: "Texas Capital Bank" })]);
  });
  it("offers an explicit correction for a wrong unposted wire-fee assignment", () => {
    expect(statementNameSuggestions({ ...line, description: "Wire out fee", confirmed_category: "Capital contribution", matched_onboarding_id: "one" }, { ...names, bankName: "Customer's Bank" }, [])).toEqual([
      expect.objectContaining({ kind: "category", value: "Wire transfer fee" }), expect.objectContaining({ kind: "vendor", value: "Customer's Bank" }),
    ]);
  });
  it("does not repeat the source-bank suggestion for the same saved spelling", () => {
    expect(statementNameSuggestions({ ...line, description: "Wire Fee", confirmed_category: "Wire transfer fee", matched_vendor: "TEXAS CAPITAL BANK" }, { ...names, bankName: "Texas Capital Bank" }, [])).toEqual([]);
  });
  it("does not choose a different saved bank when the statement bank is unknown", () => {
    expect(statementNameSuggestions({ ...line, description: "Wire Fee Harmonious LLC" }, names, []).filter((item) => item.kind !== "category")).toEqual([]);
  });
  it("recognizes the full investor name without saving or counting a receipt", () => {
    expect(statementNameSuggestions(line, names, [])).toContainEqual(expect.objectContaining({ kind: "investor", value: "one" }));
    expect(line.matched_onboarding_id).toBeUndefined();
  });
  it("recognizes vendors, recorded assets and fee-only manager names", () => {
    for (const [description, kind, value] of [["PAY HARMONIOUS LLC", "vendor", "Harmonious LLC"], ["BUY EXAMPLE HOLDINGS", "asset", "asset"], ["Management fee Casey Example", "manager", "Casey Example"]]) {
      expect(statementNameSuggestions({ ...line, description: description!, direction: "out" }, names, [])).toContainEqual(expect.objectContaining({ kind, value }));
    }
    expect(statementNameSuggestions({ ...line, description: "Casey Example" }, names, []).some((item) => item.kind === "manager")).toBe(false);
  });
  it("suggests what a line is from recognized wording", () => {
    expect(statementNameSuggestions({ ...line, description: "Management fee Casey Example" }, names, [])).toContainEqual(expect.objectContaining({ kind: "category", value: "Management fee" }));
  });
  it("suggests contribution and purchase only with explicit wording and one recognized name", () => {
    expect(statementNameSuggestions(line, names, [])).toContainEqual(expect.objectContaining({ kind: "category", value: "Capital contribution" }));
    expect(statementNameSuggestions({ ...line, description: "Purchase Example Holdings", direction: "out" }, names, [])).toContainEqual(expect.objectContaining({ kind: "category", value: "Investment purchase" }));
    expect(statementNameSuggestions({ ...line, description: "Example Investor One" }, names, []).some((item) => item.kind === "category")).toBe(false);
    expect(statementNameSuggestions({ ...line, direction: "out" }, names, []).some((item) => item.kind === "category")).toBe(false);
  });
  it("never reclassifies a confirmed category through a manager suggestion", () => {
    expect(statementNameSuggestions({ ...line, description: "Management fee Casey Example", confirmed_category: "Other income" }, names, [])).toEqual([]);
  });
  it("never replaces saved assignments or confirmed categories", () => {
    expect(statementNameSuggestions({ ...line, matched_vendor: "Existing", confirmed_category: "Other income" }, names, [])).toEqual([]);
  });
  it("does not offer changes for applied or skipped lines", () => {
    expect(statementNameSuggestions({ ...line, applied_tx_id: "tx" }, names, [])).toEqual([]);
    expect(statementNameSuggestions({ ...line, skip: true }, names, [])).toEqual([]);
  });
  it("requires whole names, never partial surnames or names outside supplied options", () => {
    expect(statementNameSuggestions({ ...line, description: "INVESTOR ONE" }, names, [])).toEqual([]);
    expect(statementNameSuggestions(line, { ...names, investors: [] }, [])).toEqual([]);
    expect(statementNameSuggestions({ ...line, description: "BUY EXAMPLE HOLDINGSON" }, names, [])).toEqual([]);
  });
  it("keeps ambiguous matches visible instead of picking a person", () => {
    const ambiguous = { ...names, investors: [...names.investors, { id: "two", name: "Example Investor One" }] };
    expect(statementNameSuggestions(line, ambiguous, []).filter((item) => item.kind === "investor").map((item) => item.value)).toEqual(["one", "two"]);
  });
  it("shares exact-description and direction matching with Bank activity", () => {
    const target = { ...line, description: "Reference 001" };
    const source = { ...line, id: "source", description: " REFERENCE  001 ", confirmed_category: "Capital contribution", matched_onboarding_id: "one" };
    expect(statementNameSuggestions(target, names, [source])).toContainEqual(expect.objectContaining({ kind: "investor", value: "one" }));
    expect(statementNameSuggestions(target, names, [{ ...source, description: "Reference 002" }])).toEqual([]);
    expect(statementNameSuggestions(target, names, [{ ...source, direction: "out" }])).toEqual([]);
  });
  it("retains conflicting saved categories for individual review", () => {
    const sources = ["Capital contribution", "Other income"].map((category, index) => ({ ...line, id: `source-${index}`, confirmed_category: category }));
    expect(statementNameSuggestions(line, names, sources).filter((item) => item.kind === "category")).toHaveLength(2);
  });
});