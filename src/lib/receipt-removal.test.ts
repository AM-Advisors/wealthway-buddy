import { describe, expect, it } from "vitest";
import { liveManualReceipts, receiptRemovalPlan, recordedReceipts } from "./receipt-removal";

const receipt = (id: string, amountCents: number, extra: Record<string, unknown> = {}) => ({ id, event: "manual_receipt_recorded", detail: { amountCents, reference: id, ...extra } });

describe("removing a receipt recorded by mistake", () => {
  it("an $82,000 commitment recorded twice ($164,000) returns to $82,000 received and Funded", () => {
    const plan = receiptRemovalPlan({ amountCents: 8_200_000, currentCents: 16_400_000, expectedCents: 8_200_000, stage: "profile_selected" });
    expect(plan).toEqual({ totalCents: 8_200_000, fundingStatus: "funded", stage: null });
  });
  it("moves an approved investor to the funded stage once the amount matches", () => {
    expect(receiptRemovalPlan({ amountCents: 8_200_000, currentCents: 16_400_000, expectedCents: 8_200_000, stage: "awaiting_funds" }).stage).toBe("funded");
  });
  it("removing the only receipt leaves nothing received and steps back from funded", () => {
    expect(receiptRemovalPlan({ amountCents: 8_200_000, currentCents: 8_200_000, expectedCents: 8_200_000, stage: "funded" }))
      .toEqual({ totalCents: 0, fundingStatus: "not_funded", stage: "awaiting_funds" });
  });
  it("never takes out more than is recorded as received", () => {
    expect(() => receiptRemovalPlan({ amountCents: 9_000_000, currentCents: 8_200_000, expectedCents: 8_200_000, stage: "funded" })).toThrow();
  });
  it("a removed receipt no longer counts and cannot be removed twice", () => {
    const events = [receipt("a", 8_200_000), receipt("b", 8_200_000), { id: "x", event: "manual_receipt_removed", subject_id: "b", detail: { reason: "Entered twice" } }];
    expect(liveManualReceipts(events).map((e) => e.id)).toEqual(["a"]);
    const rows = recordedReceipts(events);
    expect(rows.find((r) => r.id === "a")?.blocked).toBeNull();
    expect(rows.find((r) => r.id === "b")).toMatchObject({ removed: true, removedReason: "Entered twice", blocked: "Already removed." });
  });
  it("keeps receipts confirmed by a bank deposit and imported totals", () => {
    const rows = recordedReceipts([receipt("a", 100), receipt("w", 100, { source: "wix_import" }), { id: "m", event: "bank_transaction_matched", detail: { confirmsManualReceiptId: "a" } }]);
    expect(rows.every((r) => r.blocked !== null)).toBe(true);
  });
});
