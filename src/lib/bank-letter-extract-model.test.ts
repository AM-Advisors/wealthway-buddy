import { describe, expect, it } from "vitest";
import { normalizeBankLetter } from "./bank-letter-extract-model";
describe("normalizeBankLetter", () => {
  it("keeps digits only and drops a routing number that is not 9 digits", () => {
    const r = normalizeBankLetter({ accountNumber: "2025 6728 4311", routingNumber: "0913-112", bankName: " Choice  Financial Group " });
    expect(r.accountNumber).toBe("202567284311");
    expect(r.routingNumber).toBe("");
    expect(r.bankName).toBe("Choice Financial Group");
  });
  it("keeps a valid 9 digit routing number", () => {
    expect(normalizeBankLetter({ routingNumber: "091311229" }).routingNumber).toBe("091311229");
  });
});
