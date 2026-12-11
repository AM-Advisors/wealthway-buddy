import { describe, expect, it } from "vitest";
import { bankFieldsFromSaved } from "./bank-upload-reset";

describe("removing an uploaded bank letter", () => {
  it("restores the saved fields and both number confirmations", () => {
    expect(bankFieldsFromSaved({ bank_name: "Saved bank", account_name: "Saved fund", bank_address: "10 Main St", beneficiary_address: "20 Main St", account_number: "1234567890", routing_number: "091311229" })).toEqual({
      bankName: "Saved bank", accountName: "Saved fund", bankAddress: "10 Main St", beneficiaryAddress: "20 Main St", account: "1234567890", account2: "1234567890", routing: "091311229", routing2: "091311229",
    });
  });
  it("clears fields with no saved value", () => {
    expect(Object.values(bankFieldsFromSaved({}))).toEqual(Array(8).fill(""));
  });
  it("does not turn masked saved numbers into editable identifiers", () => {
    const fields = bankFieldsFromSaved({ account_number: "••••1234", routing_number: "••••1229" });
    expect([fields.account, fields.account2, fields.routing, fields.routing2]).toEqual(["", "", "", ""]);
  });
});