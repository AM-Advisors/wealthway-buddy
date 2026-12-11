import { describe, expect, it } from "vitest";
import { documentCategoryFor, mergeFundReadings, missingFundDetails, normalizeFieldValue, normalizeFundReading } from "./fund-doc-extract-model";

describe("setup reader: SEC filings", () => {
  it("keeps the public CIK but still removes tax and bank numbers", () => {
    expect(normalizeFieldValue("cik", "CIK: 0001234567")).toBe("0001234567");
    expect(normalizeFieldValue("cik", "1234567")).toBe("0001234567");
    expect(normalizeFieldValue("cik", "12345678901")).toBeNull();
    const r = normalizeFundReading({ documentKind: "form_d", fields: { cik: { value: "1234567", page: 1 }, relatedPersons: { value: "Jane Doe (Manager) EIN 12-3456789", page: 2 } }, notes: ["Account 123456789012"] });
    expect(r.documentKind).toBe("form_d");
    expect(r.fields.cik?.value).toBe("0001234567");
    expect(r.fields.relatedPersons?.value).not.toContain("12-3456789");
    expect(r.notes[0]).not.toContain("123456789012");
  });
  it("Form D files under Compliance, not Documents", () => {
    expect(documentCategoryFor("form_d")).toBeNull();
    expect(documentCategoryFor("blue_sky_notice")).toBeNull();
  });
  it("two filings with different first-sale dates need a choice", () => {
    const a = normalizeFundReading({ documentKind: "form_d", fields: { firstSaleDate: { value: "2026-01-05", page: 1 } } });
    const b = normalizeFundReading({ documentKind: "form_d", fields: { firstSaleDate: { value: "2026-02-01", page: 1 } } });
    const rows = mergeFundReadings([{ fileName: "D.pdf", reading: a }, { fileName: "DA.pdf", reading: b }], {});
    expect(rows.find((r) => r.key === "firstSaleDate")?.status).toBe("conflict");
  });
  it("lists setup details no document supplied", () => {
    const missing = missingFundDetails([], { legalName: "Fund LLC" });
    expect(missing).toContain("Management fee (%)");
    expect(missing).not.toContain("Legal name");
    expect(missing).not.toContain("SEC CIK number");
  });
});

describe("setup reader: fund tax and bank numbers", () => {
  it("reads the fund EIN and wire numbers only in their own fields and shows them masked", async () => {
    const { displayFieldValue } = await import("./fund-doc-extract-model");
    const r = normalizeFundReading({ documentKind: "wire_instructions", fields: { einNumber: { value: "12-3456789", page: 1 }, bankAccountNumber: { value: "000123456789", page: 1 }, bankRoutingNumber: { value: "021000021", page: 1 }, bankName: { value: "Bank 021000021", page: 1 } }, notes: ["Routing 021000021"] });
    expect(r.fields.einNumber?.value).toBe("123456789");
    expect(r.fields.bankAccountNumber?.value).toBe("000123456789");
    expect(r.fields.bankName?.value).not.toContain("021000021");
    expect(r.notes[0]).not.toContain("021000021");
    expect(displayFieldValue("secret", "000123456789")).toBe("•••• 6789");
  });
});
