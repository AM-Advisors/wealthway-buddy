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

describe("setup reader: readability and amount checks", async () => {
  const m = await import("./fund-doc-extract-model");
  const dm = await import("./drive-picker-model");
  it("accepts Word files and files up to 25 MB from a setup link", () => {
    expect(dm.readableAs(dm.DOCX_MIME, 1000, { allowDocx: true, maxBytes: m.SETUP_FILE_MAX_BYTES }).ok).toBe(true);
    expect(dm.readableAs("application/pdf", 20 * 1024 * 1024, { allowDocx: true, maxBytes: m.SETUP_FILE_MAX_BYTES }).ok).toBe(true);
    expect(dm.readableAs(dm.DOCX_MIME, 1000).ok).toBe(false);
  });
  it("split PDF parts keep the right page numbers", () => {
    const a = m.normalizeFundReading({ documentKind: "ppm", fields: { carryPercent: { value: "20", page: 3 } } });
    const b = m.normalizeFundReading({ documentKind: "other", fields: { carryPercent: { value: "25", page: 1 }, fundTermMonths: { value: "120", page: 2 } } });
    const c = m.combinePartReadings([{ reading: a, pageOffset: 0 }, { reading: b, pageOffset: 40 }]);
    expect(c.documentKind).toBe("ppm");
    expect(c.fields.carryPercent).toEqual({ value: "20", page: 3 });
    expect(c.fields.fundTermMonths).toEqual({ value: "120", page: 42 });
  });
  it("flags a minimum larger than the offering, like Allegis's $100,000,000", () => {
    const rows = m.mergeFundReadings([{ fileName: "PPM.pdf", reading: m.normalizeFundReading({ fields: { minInvestmentCents: { value: "100000000", page: 62 }, maxOfferingCents: { value: "5000000", page: 1 } } }) }], {});
    expect(m.amountSanityFlags(rows, {}).minInvestmentCents).toBeTruthy();
    const ok = m.mergeFundReadings([{ fileName: "PPM.pdf", reading: m.normalizeFundReading({ fields: { minInvestmentCents: { value: "50000", page: 62 }, maxOfferingCents: { value: "5000000", page: 1 } } }) }], {});
    expect(m.amountSanityFlags(ok, {}).minInvestmentCents).toBeUndefined();
  });
});
