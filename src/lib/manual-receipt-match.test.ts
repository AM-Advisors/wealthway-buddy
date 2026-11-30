import { describe, it, expect } from "vitest";
import { manualReceiptToConfirm, unmatchedImportedReceipt } from "./manual-receipt-match";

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
