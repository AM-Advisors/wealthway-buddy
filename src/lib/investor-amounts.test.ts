import { describe, expect, it } from "vitest";
import { amountTotals, investorAmounts, matchesAmountFilter } from "./investor-amounts";

const base = { signed: true, snapshotCents: null, amountAtSigningCents: null, amendedCents: null, committedCents: 25000000, receivedCents: 0 };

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
  it("keeps the amount at signing for paper-signed investors whose commitment changed later", () => {
    expect(investorAmounts({ ...base, amountAtSigningCents: 30000000 }).notes).toContain("Committed is $50,000 less than signed");
  });
  it("treats a signed amount amendment as the signed amount", () => {
    const a = investorAmounts({ ...base, snapshotCents: 20000000, amendedCents: 25000000 });
    expect(a.signedCents).toBe(25000000);
    expect(a.differs).toBe(false);
  });
  it("falls back to the commitment when signed and nothing changed since", () => {
    expect(investorAmounts(base).differs).toBe(false);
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
    expect(amountTotals(rows)).toEqual({ signedCents: 45000000, committedCents: 75000000, receivedCents: 25000000, unsigned: 1 });
  });
});
