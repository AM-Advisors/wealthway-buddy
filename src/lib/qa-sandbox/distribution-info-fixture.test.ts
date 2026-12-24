import { describe, expect, it } from "vitest";
import { createQaDistributionInfo, handleQaDistributionInfoCall, qaApproveDistribution, qaCompleteInvestor } from "./distribution-info-fixture";

describe("fictional distribution information requests", () => {
  it("sends nothing before the fund manager approves", () => {
    const s = createQaDistributionInfo();
    expect(handleQaDistributionInfoCall("distributionInfoStatusFn", {}, s)).toEqual({ open: false, rows: [] });
    expect(() => handleQaDistributionInfoCall("resendDistributionInfoRequestFn", { lineId: s.rows[0]!.lineId }, s)).toThrow(/once the fund manager has approved/);
    expect(s.emails).toHaveLength(0);
  });
  it("on approval emails only investors missing something and records each outcome", () => {
    const s = createQaDistributionInfo();
    expect(qaApproveDistribution(s)).toEqual({ informationNeeded: 4, informationRequested: 2 });
    expect(s.emails.map((e) => e.to)).toEqual(["john.smith@example.test", "robin@example.test"]);
    const status = handleQaDistributionInfoCall("distributionInfoStatusFn", {}, s) as any;
    expect(status.rows.map((r: any) => r.displayName)).not.toContain("Sam Okafor");
    expect(status.rows.find((r: any) => r.displayName === "Okafor Family Trust").outcomeLabel).toBe("Investor opted out of emails");
    expect(status.rows.find((r: any) => r.displayName === "Lena Marsh").items).toEqual(["Tax form"]);
  });
  it("refuses a second email on the same day and drops an investor once complete", () => {
    const s = createQaDistributionInfo();
    qaApproveDistribution(s);
    const id = s.rows[0]!.lineId;
    expect(() => handleQaDistributionInfoCall("resendDistributionInfoRequestFn", { lineId: id }, s)).toThrow(/already emailed today/);
    qaCompleteInvestor(s, id);
    expect((handleQaDistributionInfoCall("myDistributionInfoRequestsFn", {}, s) as any).requests).toEqual([]);
    expect(() => handleQaDistributionInfoCall("resendDistributionInfoRequestFn", { lineId: id }, s)).toThrow(/nothing left to provide/);
  });
});
