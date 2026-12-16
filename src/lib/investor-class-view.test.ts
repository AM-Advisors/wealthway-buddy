import { describe, expect, it } from "vitest";
import { investorClassLines } from "./investor-class-view";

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
