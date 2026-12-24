import { describe, expect, it } from "vitest";
import { amountAmendmentProblem, amountAmendmentStale, amountAmendmentText } from "./subscription-amount-amendment";

const ok = { signedCents: 20000000, committedCents: 25000000, newAmountCents: 25000000, reason: "Additional capital call", agreementCount: 1, openAmendment: false };

describe("subscription amount amendment", () => {
  it("is allowed when the commitment differs from the signed amount", () => {
    expect(amountAmendmentProblem(ok)).toBeNull();
  });
  it("is refused before signing, without a difference, or while one is open", () => {
    expect(amountAmendmentProblem({ ...ok, signedCents: null })).toMatch(/not signed/);
    expect(amountAmendmentProblem({ ...ok, signedCents: 25000000 })).toMatch(/no amendment is needed/);
    expect(amountAmendmentProblem({ ...ok, openAmendment: true })).toMatch(/already waiting/);
  });
  it("is refused when the commitment changed after the preparer reviewed it", () => {
    expect(amountAmendmentProblem({ ...ok, committedCents: 30000000 })).toMatch(/commitment changed/);
    expect(amountAmendmentStale(25000000, 30000000)).toBe(true);
    expect(amountAmendmentStale(25000000, 25000000)).toBe(false);
  });
  it("states both amounts and that no money moves", () => {
    const text = amountAmendmentText({ fund: "Example Fund", investor: "Example Investor", signedCents: 20000000, newCents: 25000000, reason: "Additional capital call", calledCents: 5000000 }, [{ title: "Subscription Agreement", version: "2", signedAt: "2026-01-05" }]);
    expect(text).toContain("from $200,000.00 to $250,000.00");
    expect(text).toContain("does not issue a capital call, move money");
    expect(text).toContain("Capital called on this investment to date: $50,000.00");
  });
});
