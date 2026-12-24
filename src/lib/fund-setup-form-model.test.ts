import { describe, it, expect } from "vitest";
import { changedBySection, clientNotesEdit } from "./fund-setup-form-model";
describe("changedBySection", () => {
  it("groups only changed, non-empty, saveable fields", () => {
    const r = changedBySection({ displayName: "A", legalName: "Same", carryPercent: "20", country: "X", jurisdiction: " " }, { legalName: "Same" });
    expect(r).toEqual({ fund_details: { displayName: "A" }, fees_team: { carryPercent: "20" } });
  });
  it("saves a changed fiscal year end with Fund Details", () => {
    expect(changedBySection({ fiscalYearEnd: "06-30" }, {})).toEqual({ fund_details: { fiscalYearEnd: "06-30" } });
  });
});
import { FORM_SECTIONS } from "./fund-setup-form-model";
describe("FORM_SECTIONS", () => {
  it("puts name, raise and minimum under Fund Details with no duplicate keys", () => {
    const details = FORM_SECTIONS.find((s) => s.id === "details")?.fields.map((f) => f.key) ?? [];
    expect(details.slice(0, 3)).toEqual(["displayName", "targetRaise", "minInvestment"]);
    expect(details).toContain("fiscalYearEnd");
    const investment = FORM_SECTIONS.find((s) => s.id === "investment")?.fields ?? [];
    expect(investment.map((f) => f.key)).toEqual(["targetAssetName", "targetAssetIssuer", "targetAssetSecurityType", "targetAssetPurchaseAmount", "targetAssetClosingDate", "targetAssetPurchaseTerms"]);
    expect(investment.filter((f) => f.required).map((f) => f.key)).toEqual(["targetAssetName", "targetAssetPurchaseTerms"]);
    expect(changedBySection({ targetAssetName: "Acme", targetAssetPurchaseTerms: "$10M preferred" }, {})).toEqual({ fund_details: { targetAssetName: "Acme", targetAssetPurchaseTerms: "$10M preferred" } });
    const all = FORM_SECTIONS.flatMap((s) => s.fields.map((f) => f.key));
    expect(new Set(all).size).toBe(all.length);
  });
});
describe("clientNotesEdit", () => {
  it("saves changed notes separately from core fund fields", () => {
    const vals = { legalName: "Updated Fund", client_notes: " Updated client notes " };
    expect(changedBySection(vals, { legalName: "Original Fund" })).toEqual({ fund_details: { legalName: "Updated Fund" } });
    expect(clientNotesEdit(vals, "Original notes")).toBe("Updated client notes");
  });
  it("allows notes to be cleared", () => {
    expect(clientNotesEdit({ client_notes: "   " }, "Original notes")).toBe("");
  });
  it("preserves notes when untouched or unchanged", () => {
    expect(clientNotesEdit({ legalName: "Updated Fund" }, "Original notes")).toBeNull();
    expect(clientNotesEdit({ client_notes: " Original notes " }, "Original notes")).toBeNull();
  });
});
