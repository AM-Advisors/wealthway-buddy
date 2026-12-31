import { describe, expect, it } from "vitest";
import { usesEntityInvestmentDetails } from "./investor-record-model";

describe("investment details follow a trust's recorded tax-ID choice", () => {
  it("uses individual details for a trust on a trustee's SSN", () => {
    expect(usesEntityInvestmentDetails("trust", "ssn")).toBe(false);
  });
  it("uses entity details for a trust with its own EIN", () => {
    expect(usesEntityInvestmentDetails("trust", "ein")).toBe(true);
  });
  it("does not infer individual treatment for an unanswered trust", () => {
    expect(usesEntityInvestmentDetails("trust", null)).toBe(true);
  });
  it("does not change the presentation of other investor types", () => {
    expect(usesEntityInvestmentDetails("entity", "ssn")).toBe(true);
    for (const type of ["individual", "joint", "ira"]) {
      expect(usesEntityInvestmentDetails(type, "ein")).toBe(false);
    }
  });
});