import { describe, it, expect } from "vitest";
import { bankReconciliation, gainCents, type DeductionItem } from "./distributions-inkind-model";

const fee = (kind: DeductionItem["kind"], cents: number, paidOn: string | null, payee: string | null = "AM Advisors"): DeductionItem => ({ kind, label: kind, amountCents: cents, paidOn, note: null, payee });

describe("distribution bank check", () => {
  // Rumpl: $501.00 before the wire + $70,914.90 proceeds − $5,600 fees paid = $65,815.90 in the bank and paid out.
  const deductions = [fee("harmonious_fee", 200000, "2026-11-13"), fee("k1_fee", 250000, "2026-11-13"), fee("other", 110000, "2026-11-13"), fee("carry", 0, null)];
  it("matches the bank when opening + proceeds − paid fees equals the balance", () => {
    const r = bankReconciliation({ openingCents: 50100, proceedsCents: 7091490, deductions, bankBalanceCents: 6581590, payoutCents: 6581590 });
    expect(r.expectedCents).toBe(6581590);
    expect(r.bankDiffCents).toBe(0);
    expect(r.coverDiffCents).toBe(0);
    expect(r.lines.find((l) => l.label.includes("AM Advisors"))?.cents).toBe(-200000);
  });
  it("ignores unpaid fees, which come out of the payout instead of the account", () => {
    const r = bankReconciliation({ openingCents: 0, proceedsCents: 100000, deductions: [fee("k1_fee", 2500, null)], bankBalanceCents: 100000, payoutCents: 97500 });
    expect(r.bankDiffCents).toBe(0);
    expect(r.coverDiffCents).toBe(2500);
  });
  it("reports a gap when the bank differs", () => {
    expect(bankReconciliation({ openingCents: 0, proceedsCents: 1000, deductions: [], bankBalanceCents: 900, payoutCents: 900 }).bankDiffCents).toBe(-100);
  });
  it("gain is received to date minus paid in", () => {
    expect(gainCents(5000000, 1200000)).toBe(-3800000);
    expect(gainCents(100, 150)).toBe(50);
  });
});
