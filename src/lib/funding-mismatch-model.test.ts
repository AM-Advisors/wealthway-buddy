import { describe, expect, it } from "vitest";
import { buildFundingMismatches, type MismatchInput } from "./funding-mismatch-model";

const base = (): MismatchInput => ({
  applications: [
    { id: "a1", offeringId: "f1", investorName: "Rowan Fablewood", status: "funded", fundingStatus: "settled", commitmentCents: 500_000_00 },
    { id: "a2", offeringId: "f1", investorName: "Mira Quillon", status: "funded", fundingStatus: "settled", commitmentCents: 100_000_00 },
    { id: "a3", offeringId: "f1", investorName: "Old Paper LLC", status: "funded", fundingStatus: "settled", commitmentCents: 50_000_00 },
  ],
  investments: [
    { id: "o1", applicationId: "a1", fundingStatus: "funded", isTest: false },
    { id: "o2", applicationId: "a2", fundingStatus: "not_funded", isTest: false },
  ],
  matchedBankLines: [{ id: "t1", applicationId: "a1", amountCents: 500_000_00, postedOn: "2026-12-01", name: "WIRE ROWAN" }],
  postedReceipts: [],
  countedBankLineIds: ["t1"],
  approvedWireApplicationIds: [],
  closedApplicationIds: [],
  fundNames: { f1: "Example Fund" },
});

describe("funding mismatch report", () => {
  it("lists nothing for a deposit counted on the investment", () => {
    const rows = buildFundingMismatches({ ...base(), applications: base().applications.slice(0, 1) });
    expect(rows).toEqual([]);
  });
  it("flags an older record marked funded while the investment is not", () => {
    const rows = buildFundingMismatches(base());
    expect(rows.find((r) => r.investorName === "Mira Quillon")?.kind).toBe("application_funded_investment_not");
  });
  it("flags an older record funded with no supporting deposit, wire or closing", () => {
    const rows = buildFundingMismatches(base());
    expect(rows.find((r) => r.investorName === "Old Paper LLC")?.kind).toBe("funded_without_evidence");
    const supported = buildFundingMismatches({ ...base(), approvedWireApplicationIds: ["a3"] });
    expect(supported.some((r) => r.investorName === "Old Paper LLC")).toBe(false);
  });
  it("flags a matched deposit that was never counted, once", () => {
    const input = { ...base(), countedBankLineIds: [], matchedBankLines: [{ id: "t2", applicationId: "a2", amountCents: 100_000_00, postedOn: "2026-12-02", name: "WIRE MIRA" }] };
    const rows = buildFundingMismatches(input).filter((r) => r.investorName === "Mira Quillon");
    expect(rows.map((r) => r.kind)).toEqual(["bank_match_not_counted"]);
    expect(rows[0]?.amountCents).toBe(100_000_00);
  });
  it("reports a posted accounting receipt ahead of the plain bank match", () => {
    const input = { ...base(), countedBankLineIds: [], matchedBankLines: [{ id: "t2", applicationId: "a2", amountCents: 100_000_00, postedOn: "2026-12-02", name: "WIRE MIRA" }], postedReceipts: [{ bankTransactionId: "t2", applicationId: "a2" }] };
    const rows = buildFundingMismatches(input).filter((r) => r.investorName === "Mira Quillon");
    expect(rows.map((r) => r.kind)).toEqual(["posted_receipt_not_counted"]);
  });
  it("labels test investors", () => {
    const input = base();
    input.investments[1] = { id: "o2", applicationId: "a2", fundingStatus: "not_funded", isTest: true };
    expect(buildFundingMismatches(input).find((r) => r.investorName === "Mira Quillon")?.testInvestor).toBe(true);
  });
});
