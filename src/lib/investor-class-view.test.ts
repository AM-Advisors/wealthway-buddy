import { describe, expect, it } from "vitest";
import { investorClassHoldings, investorClassLines, mergeClassHoldings } from "./investor-class-view";

const classes = [{ key: "series_a_1", name: "Series A-1" }, { key: "series_b", name: "Series B" }];
describe("investor's own class amounts", () => {
  it("shows each class with its amount for an investment divided between two classes", () => {
    expect(investorClassLines({ multipleClasses: true, approvedClasses: classes, classKey: null, investmentCents: 10_000_000,
      parts: [{ classKey: "series_a_1", amountCents: 5_000_000 }, { classKey: "series_b", amountCents: 5_000_000 }] }))
      .toEqual([{ name: "Series A-1", amountCents: 5_000_000 }, { name: "Series B", amountCents: 5_000_000 }]);
  });
  it("shows one class with the whole amount", () => {
    expect(investorClassLines({ multipleClasses: true, approvedClasses: classes, classKey: "series_b", parts: [], investmentCents: 25_000_000 }))
      .toEqual([{ name: "Series B", amountCents: 25_000_000 }]);
  });
  it("shows nothing for single-class funds, unrecorded classes or a division that no longer adds up", () => {
    expect(investorClassLines({ multipleClasses: false, approvedClasses: classes, classKey: "series_b", parts: [], investmentCents: 1 })).toEqual([]);
    expect(investorClassLines({ multipleClasses: true, approvedClasses: classes, classKey: null, parts: [], investmentCents: 1 })).toEqual([]);
    expect(investorClassLines({ multipleClasses: true, approvedClasses: classes, classKey: null, investmentCents: 12_000_000,
      parts: [{ classKey: "series_a_1", amountCents: 5_000_000 }, { classKey: "series_b", amountCents: 5_000_000 }] })).toEqual([]);
  });
});

describe("investor's Portfolio by class", () => {
  const terms = [
    { key: "series_a_1", name: "Series A-1", fee: 2, carry: 0, pref: 16 },
    { key: "series_b", name: "Series B", fee: 2, carry: 0, pref: 0 },
  ];
  const mark = { multipleClasses: true, approvedClasses: terms, classKey: null, investmentCents: 10_000_000, fundedCents: 10_000_000, sideLetter: false,
    parts: [{ classKey: "series_a_1", amountCents: 5_000_000 }, { classKey: "series_b", amountCents: 5_000_000 }] };
  it("counts each class's amount, money received and terms separately", () => {
    expect(investorClassHoldings(mark)).toEqual([
      { key: "series_a_1", name: "Series A-1", commitment_cents: 5_000_000, funded_cents: 5_000_000, fee_pct: 2, carry_pct: 0, preferred_return_pct: 16, side_letter: false },
      { key: "series_b", name: "Series B", commitment_cents: 5_000_000, funded_cents: 5_000_000, fee_pct: 2, carry_pct: 0, preferred_return_pct: 0, side_letter: false },
    ]);
  });
  it("shares money received in proportion and never loses a cent", () => {
    const lines = investorClassHoldings({ ...mark, investmentCents: 10_000_001, fundedCents: 3_333_333,
      parts: [{ classKey: "series_a_1", amountCents: 3_333_334 }, { classKey: "series_b", amountCents: 6_666_667 }] });
    expect(lines.reduce((s, l) => s + l.funded_cents, 0)).toBe(3_333_333);
  });
  it("hides class fee and carry when a side letter sets the investor's own", () => {
    expect(investorClassHoldings({ ...mark, sideLetter: true }).map((l) => [l.fee_pct, l.carry_pct, l.preferred_return_pct])).toEqual([[null, null, 16], [null, null, 0]]);
  });
  it("shows nothing for a division under review or an unapproved class", () => {
    expect(investorClassHoldings({ ...mark, investmentCents: 12_000_000 })).toEqual([]);
    expect(investorClassHoldings({ ...mark, approvedClasses: terms.slice(0, 1) })).toEqual([]);
  });
  it("adds two investments in the same fund class by class", () => {
    const merged = mergeClassHoldings([...investorClassHoldings(mark), ...investorClassHoldings({ ...mark, parts: [], classKey: "series_b", investmentCents: 2_000_000, fundedCents: 0 })]);
    expect(merged.map((l) => [l.key, l.commitment_cents, l.funded_cents])).toEqual([["series_a_1", 5_000_000, 5_000_000], ["series_b", 7_000_000, 5_000_000]]);
  });
});
