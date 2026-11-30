import { describe, expect, it } from "vitest";
import { wixReceiptPlan } from "./wix-receipt-model";

const base = { receivedCents: 1000000, currentCents: 0, expectedCents: 1000000, stage: "profile_selected", fundingStatus: "not_funded" };
describe("historical received totals", () => {
  it("records a full $10,000 receipt as funded without skipping paperwork", () => {
    expect(wixReceiptPlan(base)).toEqual({ amountCents: 1000000, totalCents: 1000000, fundingStatus: "funded", stage: null });
  });
  it("records only the $1,000 difference after $9,000 already received", () => {
    expect(wixReceiptPlan({ ...base, currentCents: 900000 }).amountCents).toBe(100000);
  });
  it("does not double-count already bank-matched $10,000", () => {
    expect(wixReceiptPlan({ ...base, currentCents: 1000000, fundingStatus: "funded" }).amountCents).toBe(0);
  });
  it("does not reduce existing receipts when the source is lower", () => {
    expect(wixReceiptPlan({ ...base, currentCents: 1100000 }).totalCents).toBe(1100000);
  });
  it("keeps $9,000 against $10,000 partially funded", () => {
    expect(wixReceiptPlan({ ...base, receivedCents: 900000 }).fundingStatus).toBe("partially_funded");
  });
  it("flags excess $11,000 against $10,000 for review", () => {
    expect(wixReceiptPlan({ ...base, receivedCents: 1100000 }).fundingStatus).toBe("overfunded");
  });
  it("ignores an empty or zero received amount", () => {
    expect(wixReceiptPlan({ ...base, receivedCents: 0 }).amountCents).toBe(0);
  });
  it("never records the same source receipt again", () => {
    expect(wixReceiptPlan({ ...base, previousSourceCents: 1000000 }).amountCents).toBe(0);
  });
  it("requires reviewed corrections to changed historical amounts", () => {
    expect(() => wixReceiptPlan({ ...base, previousSourceCents: 900000 })).toThrow("reviewed correction");
  });
  it("does not override returned money", () => {
    expect(() => wixReceiptPlan({ ...base, fundingStatus: "returned" })).toThrow("funding issue");
  });
  it("rejects invalid cents", () => {
    for (const receivedCents of [-1, 0.5, NaN, Infinity]) expect(() => wixReceiptPlan({ ...base, receivedCents })).toThrow("Review");
  });
  it("only advances an already approved investment stage", () => {
    expect(wixReceiptPlan({ ...base, stage: "awaiting_funds" }).stage).toBe("funded");
    expect(wixReceiptPlan({ ...base, stage: "closed" }).stage).toBeNull();
  });
});