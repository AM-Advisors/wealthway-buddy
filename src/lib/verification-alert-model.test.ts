import { describe, expect, it } from "vitest";
import { operationsNoticeUrl, verificationNeedsConfirmation, verificationNotice, verificationReviewTitle } from "./verification-alert-model";

describe("verification confirmation alerts", () => {
  it("names the person without changing the alert identity or destination", () => {
    const unnamed = verificationNotice({ check: "KYC", status: "review", ref: "check-a" });
    const named = verificationNotice({ check: "KYC", status: "review", ref: "check-a", subjectName: " Jane Sample " });
    expect(named).toEqual({ ...unnamed, title: "Jane Sample | KYC needs review" });
    expect(verificationReviewTitle("KYC", "Jane Sample", true)).toBe("Jane Sample | Account KYC needs review");
    expect(verificationReviewTitle("KYC", "  ", true)).toBe("Account KYC needs review");
    expect(verificationNotice({ check: "KYC", status: "review", ref: "acct-1", subjectName: "Jane Sample", account: true, clientId: "client-1", path: "/ops/investors/u1?tab=identity" })).toEqual({
      kind: "verification_confirmation",
      title: "Jane Sample | Account KYC needs review",
      ref: "KYC:acct-1:review",
      offeringId: null,
      clientId: "client-1",
      path: "/ops/investors/u1?tab=identity",
      once: true,
    });
  });
  it("states the specific outcome and labels unlinked accounts clearly", () => {
    expect(verificationNotice({ check: "KYC", status: "declined", ref: "acct-2", subjectName: "Sam Example", account: true })).toMatchObject({
      title: "Sam Example | Account KYC declined",
      placeLabel: "Unlinked account",
    });
    expect(verificationNotice({ check: "AML", status: "flagged", ref: "aml-1", subjectName: "Sam Example" })).toMatchObject({
      title: "Sam Example | AML flagged for review",
      placeLabel: "No fund linked",
    });
    expect(verificationNotice({ check: "KYC", status: "failed", ref: "kyc-1", subjectName: "Sam Example", offeringId: "fund-1" })).toEqual({
      kind: "verification_confirmation",
      title: "Sam Example | KYC failed",
      ref: "KYC:kyc-1:failed",
      offeringId: "fund-1",
      path: "/ops/queue",
      once: true,
    });
  });
  for (const check of ["KYC", "KYB", "AML"] as const) {
    it(`${check} review produces a distinct Operations notice`, () => {
      const notice = verificationNotice({ check, status: "review", ref: "fictional-check" });
      expect(notice?.kind).toBe("verification_confirmation");
      expect(notice?.ref).toBe(`${check}:fictional-check:review`);
      expect(notice?.once).toBe(true);
    });
  }
  it("ordinary pending and approved checks do not request confirmation", () => {
    for (const status of ["pending", "approved", "not_started", "", null, undefined]) {
      expect(verificationNeedsConfirmation(status)).toBe(false);
      expect(verificationNotice({ check: "AML", status, ref: "fictional" })).toBeNull();
    }
  });
  it("flagged and failed checks request confirmation without approving them", () => {
    for (const status of ["flagged", "failed", "declined", "In Review", "requires_review"]) expect(verificationNeedsConfirmation(status)).toBe(true);
  });
  it("does not project raw verification details", () => {
    const input = { check: "AML" as const, status: "review", ref: "fictional", providerPayload: { taxId: "secret", hits: ["private"] } };
    expect(verificationNotice(input)).toEqual({ kind: "verification_confirmation", title: "AML needs review", ref: "AML:fictional:review", offeringId: null, placeLabel: "No fund linked", path: "/ops/queue", once: true });
  });
  it("Fund A without an owner links directly to Operations", () => {
    expect(operationsNoticeUrl(null, "fund-a")).toBe("https://ops.harmonious.co/ops/fund/fund-a");
  });
  it("preserves record tabs and refuses external or client destinations", () => {
    expect(operationsNoticeUrl("/ops/fund/fund-a?tab=investors")).toBe("https://ops.harmonious.co/ops/fund/fund-a?tab=investors");
    for (const path of ["//example.com", "https://example.com", "/home", "/\\example.com"]) expect(operationsNoticeUrl(path)).toBe("https://ops.harmonious.co/ops/queue");
  });
});