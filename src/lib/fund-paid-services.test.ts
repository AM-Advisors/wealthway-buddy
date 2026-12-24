import { describe, expect, it } from "vitest";
import { ALWAYS_OPEN_BOOKS, PAID_AREAS, areaForServiceKey, currentOverrides, overrideReasonProblem, resolvePaidAccess } from "./fund-paid-services";
import { FUND_ACCOUNTING_SECTIONS } from "./fund-banking-sections";
import { FUND_TOP_TABS } from "./fund-tab-map";

const none = { featureKeys: [], agreementServiceKeys: [], paidServiceKeys: [], overrides: [] };

describe("Taxes and Financial statements are paid services", () => {
  it("locks both when nothing is recorded for the fund", () => {
    expect(resolvePaidAccess(none)).toEqual({ taxes: { open: false, source: null }, financial_statements: { open: false, source: null } });
  });
  it("opens when the service is on the fund's agreement", () => {
    expect(resolvePaidAccess({ ...none, featureKeys: ["TAX_DOCUMENT_DELIVERY"] }).taxes).toEqual({ open: true, source: "agreement" });
    expect(resolvePaidAccess({ ...none, agreementServiceKeys: ["financial_statements"] }).financial_statements).toEqual({ open: true, source: "agreement" });
  });
  it("opens when an invoice for the service is paid", () => {
    const access = resolvePaidAccess({ ...none, paidServiceKeys: ["tax_k1"] });
    expect(access.taxes).toEqual({ open: true, source: "invoice" });
    expect(access.financial_statements.open).toBe(false);
  });
  it("does not open from an unrelated paid service", () => {
    const access = resolvePaidAccess({ ...none, paidServiceKeys: ["wire_fee", "delaware_formation"], featureKeys: ["INVESTOR_STATEMENTS"] });
    expect(access.taxes.open).toBe(false);
    expect(access.financial_statements.open).toBe(false);
  });
  it("opens when Harmonious opened it, and locks again when Harmonious later closed it", () => {
    const opened = [{ area: "taxes", is_open: true, created_at: "2026-01-01T00:00:00Z" }];
    expect(resolvePaidAccess({ ...none, overrides: opened }).taxes).toEqual({ open: true, source: "harmonious" });
    const closed = [...opened, { area: "taxes", is_open: false, created_at: "2026-02-01T00:00:00Z" }];
    expect(resolvePaidAccess({ ...none, overrides: closed }).taxes.open).toBe(false);
    expect(currentOverrides([...closed].reverse())).toEqual({ taxes: false });
  });
  it("keeps a paid fund open even if Harmonious closed its own override", () => {
    const access = resolvePaidAccess({ ...none, paidServiceKeys: ["financial_statements"], overrides: [{ area: "financial_statements", is_open: false, created_at: "2026-02-01T00:00:00Z" }] });
    expect(access.financial_statements).toEqual({ open: true, source: "invoice" });
  });
  it("requires a reason for a Harmonious change", () => {
    expect(overrideReasonProblem("  ")).toBeTruthy();
    expect(overrideReasonProblem("Signed agreement on file")).toBeNull();
  });
  it("maps service keys to their area", () => {
    expect(areaForServiceKey("TAX_1065")).toBe("taxes");
    expect(areaForServiceKey("nav_reporting")).toBe("financial_statements");
    expect(areaForServiceKey("wire_fee")).toBeNull();
  });
});

describe("the books never depend on a purchased service", () => {
  it("keeps every Money view and the general ledger out of the paid areas", () => {
    expect(PAID_AREAS).toEqual(["taxes", "financial_statements"]);
    const money = FUND_TOP_TABS.find((t) => t.value === "money")?.group ?? [];
    for (const view of ["accounting", "transactions", "statements", "banking"]) {
      expect(money).toContain(view);
      expect(ALWAYS_OPEN_BOOKS).toContain(view);
    }
    expect(ALWAYS_OPEN_BOOKS).toContain("ledger");
    const open = FUND_ACCOUNTING_SECTIONS.filter((s) => !s.staffOnly).map((s) => s.id);
    expect(open).toEqual(expect.arrayContaining(["summary", "bookkeeping", "ledger", "bills"]));
  });
});
