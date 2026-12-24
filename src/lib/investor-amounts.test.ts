import { describe, expect, it } from "vitest";
import { agreementAmountProblem, amountTotals, investorAmounts, matchesAmountFilter } from "./investor-amounts";

const base = { signed: true, snapshotCents: null, amendedCents: null, committedCents: 25000000, receivedCents: 0 };

describe("signed, committed and received", () => {
  it("shows no signed amount before the agreement is signed", () => {
    expect(investorAmounts({ ...base, signed: false }).signedCents).toBeNull();
  });
  it("uses the signed copy's amount, not a later commitment", () => {
    const a = investorAmounts({ ...base, snapshotCents: 20000000, receivedCents: 20000000 });
    expect(a.signedCents).toBe(20000000);
    expect(a.differenceCents).toBe(5000000);
    expect(a.notes).toContain("Committed is $50,000 more than signed");
    expect(a.remainingCents).toBe(5000000);
    expect(a.notFullyReceived).toBe(true);
  });
  it("treats a signed amount amendment as the signed amount", () => {
    const a = investorAmounts({ ...base, snapshotCents: 20000000, amendedCents: 25000000 });
    expect(a.signedCents).toBe(25000000);
    expect(a.differs).toBe(false);
  });
  it("never borrows the commitment: a signed agreement with no recorded amount is not recorded yet", () => {
    const a = investorAmounts(base);
    expect(a.signedCents).toBeNull();
    expect(a.signedMissing).toBe(true);
    expect(a.differs).toBe(false);
  });
  it("takes signed for from the amount recorded from the signed agreement", () => {
    const a = investorAmounts({ ...base, agreementCents: 10000000, committedCents: 20000000 });
    expect(a.signedCents).toBe(10000000);
    expect(a.notes).toContain("Committed is $100,000 more than signed");
  });
  it("counts as received only what a bank wire proves, and shows the rest separately", () => {
    const a = investorAmounts({ ...base, receivedCents: 25000000, provenCents: 5000000 });
    expect(a.receivedCents).toBe(5000000);
    expect(a.unprovenCents).toBe(20000000);
    // Funding rules still use the recorded amount, so nothing is "still to receive".
    expect(a.remainingCents).toBe(0);
    expect(a.notFullyReceived).toBe(false);
    expect(matchesAmountFilter(a, "unproven")).toBe(true);
  });
  it("never shows more proven money than is recorded", () => {
    expect(investorAmounts({ ...base, receivedCents: 10000000, provenCents: 30000000 }).receivedCents).toBe(10000000);
  });
  it("says where the commitment came from", () => {
    expect(investorAmounts({ ...base, entrySource: "investor" }).committedSource).toBe("investor");
    expect(investorAmounts({ ...base, entrySource: "bulk" }).committedSource).toBe("harmonious");
    const fromDocs = investorAmounts({ ...base, committedCents: null, agreementCents: 4000000 });
    expect(fromDocs.committedCents).toBe(4000000);
    expect(fromDocs.committedSource).toBe("documents");
  });
  it("requires where the amount appears, and a reason for a correction", () => {
    const ok = { signed: true, amountCents: 1000000, foundIn: "Signature page", reason: "", previousCents: null };
    expect(agreementAmountProblem(ok)).toBeNull();
    expect(agreementAmountProblem({ ...ok, signed: false })).toMatch(/no signed subscription agreement/);
    expect(agreementAmountProblem({ ...ok, foundIn: "" })).toMatch(/where the amount appears/);
    expect(agreementAmountProblem({ ...ok, previousCents: 2000000 })).toMatch(/reason/);
    expect(agreementAmountProblem({ ...ok, previousCents: 1000000 })).toMatch(/already/);
  });
  it("flags money received above the commitment and never shows a negative remainder", () => {
    const a = investorAmounts({ ...base, receivedCents: 26000000 });
    expect(a.remainingCents).toBe(0);
    expect(a.notes).toContain("Received is $10,000 more than committed");
  });
  it("filters and totals", () => {
    const rows = [investorAmounts({ ...base, snapshotCents: 20000000 }), investorAmounts({ ...base, receivedCents: 25000000 }), investorAmounts({ ...base, signed: false })];
    expect(rows.filter((r) => matchesAmountFilter(r, "differs"))).toHaveLength(1);
    expect(rows.filter((r) => matchesAmountFilter(r, "not_received"))).toHaveLength(2);
    expect(amountTotals(rows)).toEqual({ signedCents: 20000000, committedCents: 75000000, receivedCents: 25000000, unprovenCents: 0, unsigned: 1, signedMissing: 1 });
  });
});
