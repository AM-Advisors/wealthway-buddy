import { describe, expect, it } from "vitest";
import { documentCategoryFor, fundSetupComparisonDetails, mergeFundReadings, normalizeFieldValue, normalizeFundReading, redactNumbers } from "@/lib/fund-doc-extract-model";

describe("fund document AI reader rules", () => {
  it("keeps found address components separate with their source and approval target", () => {
    const reading = normalizeFundReading({ documentKind: "ppm", fields: {
      addressLine1: { value: "123 Main St", page: 2 }, addressLine2: { value: "Suite 4", page: 2 },
      addressCity: { value: "Austin", page: 2 }, addressState: { value: "TX", page: 2 }, addressZip: { value: "78701", page: 2 },
      registeredAgent: { value: "Example Agent LLC", page: 3 },
    } });
    const rows = mergeFundReadings([{ fileName: "Fund.pdf", reading }], { addressCity: "Austin" });
    expect(rows.find((r) => r.key === "addressCity")).toMatchObject({ current: "Austin", status: "matches", target: "address", candidates: [{ value: "Austin", sources: [{ fileName: "Fund.pdf", page: 2 }] }] });
    expect(rows.find((r) => r.key === "addressLine1")).toMatchObject({ status: "suggested", target: "address" });
    expect(rows.find((r) => r.key === "registeredAgent")?.candidates[0]?.value).toBe("Example Agent LLC");
    expect(reading.fields.addressZip?.value).toBe("78701");
  });
  it("shows found bank and beneficiary addresses without creating a direct save path", () => {
    const reading = normalizeFundReading({ documentKind: "wire_instructions", fields: {
      bankAddress: { value: "456 Bank St, Austin, TX 78701", page: 1 }, beneficiaryAddress: { value: "123 Main St, Austin, TX 78701", page: 1 },
    } });
    const rows = mergeFundReadings([{ fileName: "Wire.pdf", reading }], {});
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.target === "reference" && r.status === "reference")).toBe(true);
    expect(rows.find((r) => r.key === "bankAddress")?.candidates[0]?.sources).toEqual([{ fileName: "Wire.pdf", page: 1 }]);
  });
  it("masks current EIN and account numbers while retaining bank comparison facts", () => {
    const values = fundSetupComparisonDetails("12-3456789", { account_number: "123456789012", routing_number: "021000021", bank_name: "Example Bank", account_name: "Example Fund", bank_address: "456 Bank St", beneficiary_address: "123 Main St" });
    expect(values).toEqual({ einNumber: "•••• 6789", bankAccountNumber: "•••• 9012", bankRoutingNumber: "•••• 0021", bankName: "Example Bank", beneficiaryName: "Example Fund", bankAddress: "456 Bank St", beneficiaryAddress: "123 Main St" });
    expect(JSON.stringify(values)).not.toContain("123456789012");
  });
  it("does not invent absent address, EIN or banking details", () => {
    expect(normalizeFundReading({ fields: {} }).fields).toEqual({});
    expect(fundSetupComparisonDetails(null, {})).toEqual({ einNumber: null, bankName: null, beneficiaryName: null, bankAddress: null, beneficiaryAddress: null, bankRoutingNumber: null, bankAccountNumber: null });
  });
  it("removes account, routing, EIN and SSN numbers from text", () => {
    expect(redactNumbers("Acct 123456789012 ABA 021000021 EIN 12-3456789 SSN 123-45-6789")).not.toMatch(/\d{6,}|\d{2}-\d{7}|\d{3}-\d{2}-\d{4}/);
  });
  it("reads 0.25% as 0.25, not 25", () => {
    expect(normalizeFieldValue("percent", "0.25%")).toBe("0.25");
    expect(normalizeFieldValue("percent", ".25")).toBe("0.25");
  });
  it("reads money and terms", () => {
    expect(normalizeFieldValue("cents", "$250,000")).toBe("25000000");
    expect(normalizeFieldValue("cents", "$20M")).toBe("2000000000");
    expect(normalizeFieldValue("months", "7 years")).toBe("84");
    expect(normalizeFieldValue("fye", "December 31")).toBe("12-31");
  });
  it("flags documents that disagree as a conflict", () => {
    const a = normalizeFundReading({ documentKind: "ppm", fields: { managementFeePercent: { value: "0.25", page: 3 } }, notes: [] });
    const b = normalizeFundReading({ documentKind: "operating_agreement", fields: { managementFeePercent: { value: "2", page: 9 } }, notes: [] });
    const rows = mergeFundReadings([{ fileName: "PPM.pdf", reading: a }, { fileName: "LLOA.pdf", reading: b }], {});
    expect(rows[0]).toMatchObject({ key: "managementFeePercent", status: "conflict" });
  });
  it("marks equal values as already matching and different ones as suggestions", () => {
    const r = normalizeFundReading({ documentKind: "ppm", fields: { carryPercent: { value: "0", page: 1 }, minInvestmentCents: { value: "250000", page: 1 } }, notes: [] });
    const rows = mergeFundReadings([{ fileName: "PPM.pdf", reading: r }], { carryPercent: "0", minInvestmentCents: "10000000" });
    expect(rows.find((x) => x.key === "carryPercent")?.status).toBe("matches");
    expect(rows.find((x) => x.key === "minInvestmentCents")?.status).toBe("suggested");
  });
  it("never offers bank details to save, only as reference", () => {
    const r = normalizeFundReading({ documentKind: "wire_instructions", fields: { bankName: { value: "First Bank", page: 1 } }, notes: [] });
    expect(mergeFundReadings([{ fileName: "wire.pdf", reading: r }], {})[0]?.status).toBe("reference");
    expect(documentCategoryFor("wire_instructions")).toBeNull();
  });
});
