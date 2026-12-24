import { describe, expect, it } from "vitest";
import { investorPickAction, mayCountFunding } from "./bank-activity-funding";

const base = { canCount: true, incoming: true, pickedOnboardingId: "a", countedOnboardingId: null };

describe("picking an investor on Bank activity", () => {
  it("counts an incoming wire toward the investor when Harmonious staff pick them", () => {
    expect(investorPickAction(base)).toBe("count");
  });
  it("only labels the line when the person may not count funding", () => {
    expect(investorPickAction({ ...base, canCount: false })).toBe("tag_only");
  });
  it("lets Harmonious and the fund's own listed manager count, and nobody else", () => {
    expect(mayCountFunding({ staff: true, listedManagerOfFund: false })).toBe(true);
    expect(mayCountFunding({ staff: false, listedManagerOfFund: true })).toBe(true);
    expect(mayCountFunding({ staff: false, listedManagerOfFund: false })).toBe(false);
  });
  it("never counts a payment going out", () => {
    expect(investorPickAction({ ...base, incoming: false })).toBe("tag_only");
  });
  it("only clears the label when no investor is picked", () => {
    expect(investorPickAction({ ...base, pickedOnboardingId: null })).toBe("tag_only");
  });
  it("does not count the same wire twice", () => {
    expect(investorPickAction({ ...base, countedOnboardingId: "a" })).toBe("already_counted");
  });
  it("refuses moving or clearing a wire that already counts toward an investor", () => {
    expect(investorPickAction({ ...base, pickedOnboardingId: "b", countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
    expect(investorPickAction({ ...base, pickedOnboardingId: null, countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
    expect(investorPickAction({ ...base, canCount: false, pickedOnboardingId: "b", countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
  });
});

import { wireFundingStatus, waitingStatementDeposits } from "./bank-activity-funding";
import { additionalDepositReview, mayCoverEarlierReceipt } from "./manual-receipt-match";

describe("wire status beside an investor", () => {
  const base = { incoming: true, investorId: "inv", countedOnboardingId: null, inBankActivity: true };
  it("shows counted once the receipt is recorded", () => {
    expect(wireFundingStatus({ ...base, countedOnboardingId: "inv" })).toEqual({ status: "counted", reason: null });
  });
  it("shows counted when one wire is split across several investor receipts", () => {
    expect(wireFundingStatus({ ...base, investorId: null, counted: true })).toEqual({ status: "counted", reason: null });
  });
  it("waits for the statement to be applied", () => {
    expect(wireFundingStatus({ ...base, inBankActivity: false })?.status).toBe("waiting_for_apply");
  });
  it("needs review when money was already recorded during migration", () => {
    expect(wireFundingStatus({ ...base, earlierImportedReceipt: true })).toEqual({ status: "needs_review", reason: "earlier_receipt" });
  });
  it("needs review for a labelled deposit that never counted, such as an older hand-entered line", () => {
    expect(wireFundingStatus(base)).toEqual({ status: "needs_review", reason: "not_counted" });
    expect(wireFundingStatus({ ...base, canCount: false })?.reason).toBe("needs_authorized_person");
  });
  it("shows nothing for payments out or lines without an investor", () => {
    expect(wireFundingStatus({ ...base, incoming: false })).toBeNull();
    expect(wireFundingStatus({ ...base, investorId: null })).toBeNull();
  });
  it("totals only matched, unapplied, unskipped deposits", () => {
    expect(waitingStatementDeposits([
      { direction: "in", amount_cents: 10000000, matched_onboarding_id: "a" },
      { direction: "in", amount_cents: 5000000, matched_onboarding_id: "b", applied_tx_id: "tx" },
      { direction: "in", amount_cents: 2500000, matched_onboarding_id: "c", skip: true },
      { direction: "out", amount_cents: 100, matched_onboarding_id: "d" },
      { direction: "in", amount_cents: 700 },
    ])).toEqual({ count: 1, totalCents: 10000000 });
  });
});

describe("wire linked to earlier imported money", () => {
  const imported = [{ id: "r1", amountCents: 10000000, source: "wix_import" }];
  it("never adds money twice: a linked wire leaves less earlier money to account for", () => {
    const first = additionalDepositReview(imported, [], 10000000, 6000000)!;
    expect(first.uncoveredCents).toBe(10000000);
    expect(mayCoverEarlierReceipt(first)).toBe(true);
    const second = additionalDepositReview(imported, [{ confirmsManualReceiptId: null, coversHistoricalCents: 6000000 }], 10000000, 5000000)!;
    expect(second.uncoveredCents).toBe(4000000);
    expect(mayCoverEarlierReceipt(second)).toBe(false);
  });
  it("stops asking once reviewed wires account for all the earlier money", () => {
    expect(additionalDepositReview(imported, [{ confirmsManualReceiptId: null, coversHistoricalCents: 10000000 }], 10000000, 5000000)).toBeNull();
  });
});
