import { describe, expect, it } from "vitest";
import { bankEvidenceMismatch, last4FromFileName } from "./bank-evidence-match";

describe("bank evidence match", () => {
  it("reads the account ending from a wire letter file name", () => {
    expect(last4FromFileName("am-spv-fund-management-llc_Wire-Details-Checking-3219 (1).pdf")).toBe("3219");
  });
  it("flags a different bank on statements than the entered instructions", () => {
    const msg = bankEvidenceMismatch({ bankName: "Choice Financial Group", accountMasked: "••••5555" }, [{ source: "statement", bankName: "Mercury", last4: "3219", label: "Mercury 3219" }]);
    expect(msg).toContain("Mercury ending 3219");
  });
  it("is quiet when the evidence matches", () => {
    expect(bankEvidenceMismatch({ bankName: "Mercury", accountMasked: "••••3219" }, [{ source: "letter", bankName: null, last4: "3219", label: "letter" }])).toBeNull();
  });
  it("recognizes the account service and partner bank for the same 3219 account", () => {
    expect(bankEvidenceMismatch({ bankName: "Choice Financial Group", accountMasked: "••••3219" }, [{ source: "statement", bankName: "Mercury", last4: "3219", label: "statement" }])).toBeNull();
  });
  it("still flags an unrelated bank even with the same last four", () => {
    expect(bankEvidenceMismatch({ bankName: "Unrelated Bank", accountMasked: "••••3219" }, [{ source: "statement", bankName: "Mercury", last4: "3219", label: "statement" }])).not.toBeNull();
  });
});
