import { describe, expect, it } from "vitest";
import { showFundingApproval } from "./readiness-presentation";

describe("funding approval presentation", () => {
  it("hides the notice and action when Ready to Close", () => {
    expect(showFundingApproval({ closeReady: true, items: [] })).toBe(false);
  });
  it("hides them when funding is complete even with another close blocker", () => {
    expect(showFundingApproval({ closeReady: false, items: [{ key: "funding", status: "complete" }, { key: "acceptance", status: "needs_fund_manager" }] })).toBe(false);
  });
  it("keeps them available for an unfunded investment awaiting approval", () => {
    expect(showFundingApproval({ closeReady: false, items: [{ key: "funding", status: "not_started" }] })).toBe(true);
  });
  it("keeps them available for a partial receipt", () => {
    expect(showFundingApproval({ closeReady: false, items: [{ key: "funding", status: "in_progress" }] })).toBe(true);
  });
  it("hides them for terminal investments", () => {
    for (const terminal of ["closed", "declined", "cancelled"]) expect(showFundingApproval({ terminal })).toBe(false);
  });
  it("does not show the notice before readiness is loaded", () => {
    expect(showFundingApproval(undefined)).toBe(false);
  });
});