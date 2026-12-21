import { describe, it, expect } from "vitest";
import { manualReceiptToConfirm, unmatchedImportedReceipt, additionalDepositReview, additionalDepositConfirmed } from "./manual-receipt-match";

describe("hand-recorded receipt then bank deposit counts once", () => {
  it("a bank deposit of the same amount confirms the hand-recorded receipt", () => {
    expect(manualReceiptToConfirm([{ id: "m1", amountCents: 5_000_000 }], [], 5_000_000)).toBe("m1");
  });
  it("a receipt already confirmed by an earlier bank deposit is not reused", () => {
    expect(manualReceiptToConfirm([{ id: "m1", amountCents: 5_000_000 }], [{ confirmsManualReceiptId: "m1" }], 5_000_000)).toBeNull();
  });
  it("a different amount is new money", () => {
    expect(manualReceiptToConfirm([{ id: "m1", amountCents: 5_000_000 }], [], 2_500_000)).toBeNull();
  });
});
describe("imported cumulative receipts", () => {
  const imported = [{ id: "historical", amountCents: 900000, source: "wix_import" }];
  it("requires review before a differently sized bank deposit can add again", () => {
    expect(manualReceiptToConfirm(imported, [], 500000)).toBeNull();
    expect(unmatchedImportedReceipt(imported, [])).toBe(true);
  });
  it("allows the same $9,000 bank receipt to confirm existing historical money", () => {
    expect(manualReceiptToConfirm(imported, [], 900000)).toBe("historical");
    expect(unmatchedImportedReceipt(imported, [{ confirmsManualReceiptId: "historical" }])).toBe(false);
  });
  it("leaves ordinary manual receipts on their existing matching path", () => {
    expect(unmatchedImportedReceipt([{ id: "manual", amountCents: 900000, source: "manual_entry" }], [])).toBe(false);
  });
});

describe("additional deposit review", () => {
  const receipts = [{ id: "historical", amountCents: 10_000_000, source: "wix_import" }];
  it("reviews $75,000 added to $100,000 as $175,000, without automatically confirming", () => {
    const review = additionalDepositReview(receipts, [], 10_000_000, 7_500_000)!;
    expect(review.totalCents).toBe(17_500_000);
    expect(review.historicalCents).toBe(10_000_000);
    expect(additionalDepositConfirmed(review)).toBe(false);
    expect(additionalDepositConfirmed(review, review)).toBe(true);
  });
  it("requires fresh review when received, deposit or imported receipts change", () => {
    const review = additionalDepositReview(receipts, [], 10_000_000, 7_500_000)!;
    for (const changed of [{ ...review, currentCents: 9_000_000 }, { ...review, depositCents: 8_000_000 }, { ...review, receiptKey: "different" }]) expect(additionalDepositConfirmed(review, changed)).toBe(false);
  });
  it("keeps equal-amount historical confirmation from adding money again", () => {
    expect(additionalDepositReview(receipts, [], 10_000_000, 10_000_000)).toBeNull();
    expect(manualReceiptToConfirm(receipts, [], 10_000_000)).toBe("historical");
  });
});
