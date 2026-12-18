import { describe, expect, it } from "vitest";
import { applicationMayShowFunded, automaticInvestorMatch, receiptRoute, undoMatchDecision } from "./receipt-gate";

const inv = (fundingStatus: string | null) => ({ onboardingId: "o1", fundingStatus });

describe("one receipt process", () => {
  it("keeps the older record when no investment is linked", () => {
    expect(receiptRoute({ investment: null, bankTransactionId: "t", actorIsStaff: false })).toBe("legacy_record");
    expect(applicationMayShowFunded("legacy_record", null)).toBe(true);
  });
  it("counts a bank line through the investment when Harmonious matches it", () => {
    expect(receiptRoute({ investment: inv("not_funded"), bankTransactionId: "t", actorIsStaff: true })).toBe("count_bank_line");
  });
  it("never counts the same bank line twice", () => {
    expect(receiptRoute({ investment: inv("funded"), bankTransactionId: "t", lineAlreadyCounted: true, actorIsStaff: true })).toBe("already_funded");
  });
  it("does not mark funding received from a manager match or an approval with no bank line", () => {
    expect(receiptRoute({ investment: inv("not_funded"), bankTransactionId: "t", actorIsStaff: false })).toBe("needs_harmonious_match");
    expect(receiptRoute({ investment: inv("partially_funded"), actorIsStaff: true })).toBe("needs_harmonious_match");
    expect(applicationMayShowFunded("needs_harmonious_match", "partially_funded")).toBe(false);
  });
  it("shows the application funded only when the investment is fully funded", () => {
    expect(applicationMayShowFunded("count_bank_line", "partially_funded")).toBe(false);
    expect(applicationMayShowFunded("count_bank_line", "funded")).toBe(true);
    expect(applicationMayShowFunded("already_funded", "overfunded")).toBe(true);
  });
});

describe("automatic matching", () => {
  it("never matches on amount alone", () => {
    expect(automaticInvestorMatch({ referenceMatched: false, hasInvestment: true, actorIsStaff: true })).toBe("leave_for_person");
    expect(automaticInvestorMatch({ referenceMatched: false, hasInvestment: false, actorIsStaff: true })).toBe("leave_for_person");
  });
  it("counts an exact reference through the investment for Harmonious only", () => {
    expect(automaticInvestorMatch({ referenceMatched: true, hasInvestment: true, actorIsStaff: true })).toBe("count");
    expect(automaticInvestorMatch({ referenceMatched: true, hasInvestment: true, actorIsStaff: false })).toBe("leave_for_person");
    expect(automaticInvestorMatch({ referenceMatched: true, hasInvestment: false, actorIsStaff: false })).toBe("legacy_record");
  });
});

describe("undo match", () => {
  const base = { lineCounted: false, hasInvestment: false, applicationClosed: false, otherFundingEvidence: false };
  it("refuses once the deposit is counted toward funding", () => {
    expect(undoMatchDecision({ ...base, lineCounted: true, hasInvestment: true })).toBe("refuse_counted");
  });
  it("reverses the payment and funding with the match on an older record", () => {
    expect(undoMatchDecision(base)).toBe("clear_and_reopen_funding");
  });
  it("leaves funding alone when other evidence supports it or an investment owns it", () => {
    expect(undoMatchDecision({ ...base, otherFundingEvidence: true })).toBe("clear_label");
    expect(undoMatchDecision({ ...base, hasInvestment: true })).toBe("clear_label");
  });
  it("refuses on a closed investor", () => {
    expect(undoMatchDecision({ ...base, applicationClosed: true })).toBe("refuse_closed");
  });
});
