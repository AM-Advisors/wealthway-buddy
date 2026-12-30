import { describe, expect, it } from "vitest";
import { BANK_INFORMATION_HEADER, bankInformationRow } from "./distribution-bank-information";

const base = {
  beneficiaryName: "Example Family Trust", fallbackName: "Example", bankName: "Example Bank", routingNumber: "011000015", swift: null,
  accountNumber: "000123456", custodianAccount: null, method: "wire", netCents: 1234567, reference: "Distribution, Example Fund",
  address: { line1: "1 Main St", line2: "Suite 2", city: "Austin", region: "TX", postalCode: "78701", country: "US" },
};

describe("bank account information sheet", () => {
  it("lists the ten requested fields in order, then notes", () => {
    expect([...BANK_INFORMATION_HEADER]).toEqual(["Beneficiary name", "Beneficiary address", "Bank name", "Bank address", "ABA routing number", "Account number", "Account type", "Wire amount", "Payment reference", "For Further Credit (FFC)", "Notes"]);
  });
  it("fills saved details as text and leaves unsaved ones blank", () => {
    expect(bankInformationRow(base)).toEqual(["Example Family Trust", "1 Main St, Suite 2, Austin, TX 78701", "Example Bank", "", "011000015", "000123456", "", "12345.67", "Distribution, Example Fund", "", "Bank address not collected."]);
  });
  it("warns when the saved details are ACH or have no address", () => {
    const row = bankInformationRow({ ...base, method: "ach", address: null });
    expect(row[1]).toBe("");
    expect(row[10]).toContain("Saved as ACH details");
    expect(row[10]).toContain("No beneficiary address saved.");
  });
  it("never puts a SWIFT code in the ABA column", () => {
    const row = bankInformationRow({ ...base, routingNumber: null, swift: "ABCDUS33" });
    expect(row[4]).toBe("");
    expect(row[10]).toContain("SWIFT code: ABCDUS33");
  });
});
