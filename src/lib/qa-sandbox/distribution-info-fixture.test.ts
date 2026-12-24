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

describe("fictional requests to confirm information before a distribution", () => {
  it("asks every investor without needing a distribution, and never emails twice in a day", () => {
    const s = createQaDistributionInfo();
    const before = handleQaDistributionInfoCall("infoConfirmationStatusFn", {}, s) as any;
    expect(before.summary).toBe("0 of 5 confirmed · 5 not asked yet");
    expect(handleQaDistributionInfoCall("requestInfoConfirmationsFn", { onboardingIds: null }, s)).toEqual({ asked: 5, sent: 3, notSent: 2, remaining: 0 });
    expect(s.confirmationEmails.map((e) => e.to)).toEqual(["john.smith@example.test", "robin@example.test", "sam@example.test"]);
    expect(s.confirmationEmails[2]!.items).toEqual([]);
    expect(s.managerApproved).toBe(false);
    const second = handleQaDistributionInfoCall("requestInfoConfirmationsFn", { onboardingIds: null }, s) as any;
    expect(second.sent).toBe(0);
    expect(() => handleQaDistributionInfoCall("requestInfoConfirmationsFn", { onboardingIds: [s.rows[0]!.lineId] }, s)).toThrow(/already emailed today/);
  });
  it("lets the investor confirm only their own open request, once, while missing items stay listed", () => {
    const s = createQaDistributionInfo();
    handleQaDistributionInfoCall("requestInfoConfirmationsFn", { onboardingIds: null }, s);
    const mine = handleQaDistributionInfoCall("myInfoConfirmationsFn", {}, s) as any;
    expect(mine.requests[0].details.find((d: any) => d.label === "Bank account for payment")).toMatchObject({ value: "Not on file", missing: true });
    expect(() => handleQaDistributionInfoCall("confirmMyInformationFn", { confirmationId: s.rows[1]!.lineId }, s)).toThrow(/not open for your account/);
    expect(handleQaDistributionInfoCall("confirmMyInformationFn", { confirmationId: s.rows[0]!.lineId }, s)).toEqual({ confirmed: true, stillNeeded: 2 });
    expect(() => handleQaDistributionInfoCall("confirmMyInformationFn", { confirmationId: s.rows[0]!.lineId }, s)).toThrow(/not open/);
    const after = handleQaDistributionInfoCall("infoConfirmationStatusFn", {}, s) as any;
    const john = after.rows.find((r: any) => r.name === "John Smith");
    expect(john).toMatchObject({ state: "confirmed", items: ["Bank account", "Tax form"] });
    expect((handleQaDistributionInfoCall("myInfoConfirmationsFn", {}, s) as any).requests).toEqual([]);
  });
});

describe("fictional payment hold release", () => {
  it("holds asked investors, and only Harmonious releases the hold with a reason", () => {
    const s = createQaDistributionInfo();
    handleQaDistributionInfoCall("requestInfoConfirmationsFn", { onboardingIds: null }, s);
    const id = s.rows[1]!.lineId;
    const row = () => (handleQaDistributionInfoCall("infoConfirmationStatusFn", {}, s) as any).rows.find((r: any) => r.onboardingId === id);
    expect(row().held).toBe(true);
    expect((handleQaDistributionInfoCall("infoConfirmationStatusFn", {}, s, "manager") as any).canReleaseHold).toBe(false);
    expect(() => handleQaDistributionInfoCall("releaseConfirmationHoldFn", { onboardingId: id, reason: "Confirmed by phone today" }, s, "manager")).toThrow(/only Harmonious/);
    expect(() => handleQaDistributionInfoCall("releaseConfirmationHoldFn", { onboardingId: id, reason: "ok" }, s)).toThrow(/at least 10 characters/);
    expect(handleQaDistributionInfoCall("releaseConfirmationHoldFn", { onboardingId: id, reason: "Confirmed by phone today" }, s)).toEqual({ released: true });
    expect(row()).toMatchObject({ held: false, holdReleased: true, holdReleaseReason: "Confirmed by phone today" });
    expect(() => handleQaDistributionInfoCall("releaseConfirmationHoldFn", { onboardingId: id, reason: "Confirmed by phone today" }, s)).toThrow(/no open payment hold/);
  });
});
