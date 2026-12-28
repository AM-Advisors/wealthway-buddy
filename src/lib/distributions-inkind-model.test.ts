import { describe, expect, it } from "vitest";
import { allocateShares, distributionFee, saleTotalCents, lpWaterfall, poolAfterDeductions, validateSetup, CASH_DISTRIBUTION_FEE_CENTS } from "./distributions-inkind-model";
import { completeSaleFigures, allocateProRata, returnPct, enrichDistributionRows, investedTotalCents } from "./distributions-inkind-model";

describe("in-kind distributions", () => {
  it("allocates every whole share by weight", () => {
    const r = allocateShares(100, [{ key: "a", weight: 1 }, { key: "b", weight: 1 }, { key: "c", weight: 1 }]);
    expect(r.allocations.reduce((s, a) => s + a.shares, 0)).toBe(100);
    expect(r.allocations.map((a) => a.shares)).toEqual([34, 33, 33]);
    expect(r.unallocated).toBe(0);
  });
  it("handles zero weights", () => {
    expect(allocateShares(10, [{ key: "a", weight: 0 }]).unallocated).toBe(10);
  });
  it("records standard and agreed operational fees without separate approval", () => {
    expect(distributionFee("cash")).toEqual({ harmoniousFeeCents: CASH_DISTRIBUTION_FEE_CENTS, custodianCostCents: 0, needsApproval: false });
    expect(saleTotalCents(168845, 0.42)).toBe(7091490);
    expect(saleTotalCents(null, 0.42)).toBeNull();
    expect(distributionFee("cash", { harmoniousFeeCents: 200000 })).toEqual({ harmoniousFeeCents: 200000, custodianCostCents: 0, needsApproval: false });
    expect(distributionFee("cash", { harmoniousFeeCents: 300000 }).needsApproval).toBe(false);
    expect(distributionFee("shares", { harmoniousFeeCents: 100, custodianCostCents: 50 }).needsApproval).toBe(false);
  });
  it("validates share inputs", () => {
    expect(validateSetup({ kind: "shares", shareCount: 1.5 }).length).toBeGreaterThan(0);
    expect(validateSetup({ kind: "cash", cashCents: 100 })).toEqual([]);
  });
});

describe("lpWaterfall (LPA 8.01: capital back first, then 80/20)", () => {
  it("is all return of capital below contributions", () => {
    expect(lpWaterfall({ amountCents: 1_930_599, contributedCents: 11_000_000, priorDistributedCents: 0, carryBps: 2000 })).toEqual({ lpCents: 1_930_599, gpCents: 0, returnOfCapitalCents: 1_930_599 });
  });
  it("starts carry once capital is returned mid-distribution", () => {
    expect(lpWaterfall({ amountCents: 15_000, contributedCents: 10_000, priorDistributedCents: 0, carryBps: 2000 })).toEqual({ lpCents: 14_000, gpCents: 1_000, returnOfCapitalCents: 10_000 });
  });
  it("takes 20% of everything once fully returned", () => {
    expect(lpWaterfall({ amountCents: 10_000, contributedCents: 10_000, priorDistributedCents: 12_000, carryBps: 2000 }).gpCents).toBe(2_000);
  });
});

describe("poolAfterDeductions", () => {
  it("subtracts only unpaid fees", () => {
    const r = poolAfterDeductions(6_581_590, [
      { kind: "harmonious_fee", label: "", amountCents: 200_000, paidOn: "2026-11-13", note: null },
      { kind: "k1_fee", label: "", amountCents: 250_000, paidOn: null, note: null },
      { kind: "carry", label: "", amountCents: 999, paidOn: null, note: null },
    ]);
    expect(r).toEqual({ unpaidCents: 250_000, poolCents: 6_331_590 });
  });
});

describe("completeSaleFigures", () => {
  it("works out the Rumpl price from shares and proceeds", () => {
    expect(completeSaleFigures({ shares: 168845, proceedsCents: 7091490 })).toMatchObject({ price: 0.42, derived: "price" });
  });
  it("works out proceeds from shares and price", () => {
    expect(completeSaleFigures({ shares: 168845, price: 0.42 }).proceedsCents).toBe(7091490);
  });
  it("works out shares from price and proceeds", () => {
    expect(completeSaleFigures({ price: 0.42, proceedsCents: 7091490 }).shares).toBe(168845);
  });
  it("leaves a single figure alone", () => {
    expect(completeSaleFigures({ shares: 100 }).derived).toBeNull();
  });
});

describe("pro-rata view", () => {
  it("splits Rumpl's 168,845 shares into whole shares that add up exactly", () => {
    const parts = allocateProRata(168845, [110000, 95000, 50000, 25000, 25000, 15000, 15000, 10000, 10000, 10000, 10000]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(168845);
    expect(parts.every(Number.isInteger)).toBe(true);
  });
  it("shows a paid fee per investor without changing what they receive", () => {
    const rows = [{ cashCents: 7500, netCents: 7500, paidInCents: 75000 }, { cashCents: 2500, netCents: 2500, paidInCents: 25000 }];
    const out = enrichDistributionRows(rows, [{ kind: "harmonious_fee", label: "Fee", amountCents: 200000, paidOn: "2026-11-13", note: null }], null);
    expect(out.map((r) => r.paidFeeShareCents)).toEqual([150000, 50000]);
    expect(out.map((r) => r.netCents)).toEqual([7500, 2500]);
  });
  it("reports percentage returned, with a gain above 100", () => {
    expect(returnPct(10000000, 1755009)).toBe(17.55);
    expect(returnPct(100, 150)).toBe(150);
    expect(returnPct(0, 5)).toBeNull();
  });
});

describe("investment amount on the distribution overview", () => {
  it("adds up what the investors in the distribution actually put in", () => {
    expect(investedTotalCents([
      { paidInCents: 3750000 },
      { paidInCents: 5000000 },
      { paidInCents: 250000000 },
    ])).toBe(258750000);
  });
  it("ignores investors with no recorded capital instead of counting them as negative", () => {
    expect(investedTotalCents([
      { paidInCents: 5000000 },
      { paidInCents: 0 },
      { paidInCents: null },
      { paidInCents: -100 },
      {},
    ])).toBe(5000000);
  });
  it("shows zero for a distribution with no investors", () => {
    expect(investedTotalCents([])).toBe(0);
  });
});
