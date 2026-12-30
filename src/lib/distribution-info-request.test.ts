import { describe, expect, it } from "vitest";
import { countLabel, currentLineLogin, identityEvidenceWithLoginCheck, identityEvidenceWithRecentClear, recordedAmlEvidence, missingInfoItems, outcomeLabel, requestOpen, resendProblem, type InfoFacts } from "./distribution-info-request";

const complete: InfoFacts = {
  kind: "cash", netCents: 500_000, hasAccount: true, destinationVerified: true, approvedAccountOnFile: true, accountInReview: false,
  confirmationRequired: false, confirmedAt: null, confirmationOpen: true, taxDocument: "clear", identity: "clear",
};
const keys = (f: Partial<InfoFacts>) => missingInfoItems({ ...complete, ...f }).map((i) => i.key);

describe("distribution information request", () => {
  it("asks for nothing when nothing is missing, so no email goes out", () => {
    expect(keys({})).toEqual([]);
  });
  it("asks for a bank account only when cash is owed and none is on file or in review", () => {
    expect(keys({ destinationVerified: false, approvedAccountOnFile: false })).toEqual(["bank_details"]);
    expect(keys({ destinationVerified: false, approvedAccountOnFile: false, accountInReview: true })).toEqual([]);
    expect(keys({ destinationVerified: false, approvedAccountOnFile: false, kind: "shares" })).toEqual([]);
    expect(keys({ destinationVerified: false, approvedAccountOnFile: false, netCents: 0 })).toEqual([]);
  });
  it("asks for payout confirmation only while the investor can still confirm", () => {
    expect(keys({ confirmationRequired: true })).toEqual(["payout_confirmation"]);
    expect(keys({ confirmationRequired: true, confirmedAt: "2026-12-01T00:00:00Z" })).toEqual([]);
    expect(keys({ confirmationRequired: true, confirmationOpen: false })).toEqual([]);
  });
  it("asks for a missing tax form and a renewal for an expired one", () => {
    expect(keys({ taxDocument: "missing" })).toEqual(["tax_form"]);
    expect(keys({ taxDocument: "expired" })).toEqual(["tax_form_renewal"]);
  });
  it("does not ask for another tax form while an uploaded copy is awaiting review", () => {
    expect(keys({ taxDocument: "missing", taxDocumentReviewPending: true })).toEqual([]);
    expect(keys({ taxDocument: "expired", taxDocumentReviewPending: true })).toEqual([]);
    expect(keys({ taxDocument: "missing", taxDocumentReviewPending: true, identity: "missing" })).toEqual(["identity_check"]);
  });
  it("asks for the identity check when none is approved", () => {
    expect(keys({ identity: "unknown" })).toEqual(["identity_check"]);
    expect(keys({ identity: "expired" })).toEqual(["identity_check"]);
  });
  it("reuses a person-level identity clear for exactly 120 days when investment evidence is missing", () => {
    const now = new Date("2026-12-28T23:44:00Z");
    const day = 24 * 60 * 60 * 1000;
    const clearedAt = new Date(now.getTime() - 120 * day).toISOString();
    expect(identityEvidenceWithRecentClear("unknown", "approved", clearedAt, now)).toBe("clear");
    expect(identityEvidenceWithRecentClear("missing", "verified", clearedAt, now)).toBe("clear");
  });
  it("does not invent a clear for an old, undated or adverse identity result", () => {
    const now = new Date("2026-12-28T23:44:00Z");
    const day = 24 * 60 * 60 * 1000;
    const recent = new Date(now.getTime() - 10 * day).toISOString();
    const old = new Date(now.getTime() - 120 * day - 1).toISOString();
    expect(identityEvidenceWithRecentClear("unknown", "approved", old, now)).toBe("unknown");
    expect(identityEvidenceWithRecentClear("unknown", "approved", null, now)).toBe("unknown");
    expect(identityEvidenceWithRecentClear("blocked", "approved", recent, now)).toBe("blocked");
    expect(identityEvidenceWithRecentClear("expired", "approved", recent, now)).toBe("expired");
  });
  it("uses a person's approved, dated AML screening when the investment has no separate result", () => {
    expect(recordedAmlEvidence("unknown", "approved", "2026-12-20T15:00:00Z")).toBe("clear");
    expect(recordedAmlEvidence("missing", "clear", "2026-12-20T15:00:00Z")).toBe("clear");
  });
  it("never clears AML from an undated approval or over adverse evidence", () => {
    expect(recordedAmlEvidence("unknown", "approved", null)).toBe("unknown");
    expect(recordedAmlEvidence("unknown", "approved", "not-a-date")).toBe("unknown");
    expect(recordedAmlEvidence("blocked", "approved", "2026-12-20T15:00:00Z")).toBe("blocked");
    expect(recordedAmlEvidence("unknown", "declined", "2026-12-20T15:00:00Z")).toBe("blocked");
  });
  it("counts an approved login identity check as done, within the same 120 days", () => {
    const now = new Date("2026-12-29T15:00:00Z");
    const day = 24 * 60 * 60 * 1000;
    const ago = (d: number) => new Date(now.getTime() - d * day).toISOString();
    expect(identityEvidenceWithLoginCheck("unknown", [{ status: "approved", decided_at: null, created_at: ago(4) }], now)).toBe("clear");
    expect(identityEvidenceWithLoginCheck("unknown", [{ status: "pending", created_at: ago(0) }, { status: "approved", created_at: ago(4) }], now)).toBe("clear");
    expect(identityEvidenceWithLoginCheck("unknown", [{ status: "approved", created_at: ago(121) }], now)).toBe("unknown");
    expect(identityEvidenceWithLoginCheck("unknown", [{ status: "approved", decided_at: ago(2), created_at: ago(200) }], now)).toBe("clear");
    expect(identityEvidenceWithLoginCheck("unknown", [], now)).toBe("unknown");
  });
  it("never reaches past a later declined, expired or in-review login check, and never overrides adverse evidence", () => {
    const now = new Date("2026-12-29T15:00:00Z");
    const recent = "2026-12-25T15:00:00Z";
    for (const status of ["declined", "expired", "review"]) {
      expect(identityEvidenceWithLoginCheck("unknown", [{ status, created_at: "2026-12-28T00:00:00Z" }, { status: "approved", created_at: recent }], now)).toBe("unknown");
    }
    expect(identityEvidenceWithLoginCheck("blocked", [{ status: "approved", created_at: recent }], now)).toBe("blocked");
    expect(identityEvidenceWithLoginCheck("expired", [{ status: "approved", created_at: recent }], now)).toBe("expired");
  });
  it("never turns a blocked result or a hold into a request to the investor", () => {
    expect(keys({ identity: "blocked", taxDocument: "blocked" })).toEqual([]);
    const text = JSON.stringify(missingInfoItems({ ...complete, identity: "unknown", taxDocument: "missing", destinationVerified: false, approvedAccountOnFile: false, hasAccount: false }));
    expect(text).not.toMatch(/hold|sanction|screening|aml/i);
  });
  it("asks an investor without an account to set one up first", () => {
    expect(keys({ hasAccount: false, confirmationRequired: true })).toEqual(["account"]);
  });
  it("allows one request a day", () => {
    const now = new Date("2026-12-24T15:00:00Z");
    expect(resendProblem("2026-12-24T01:00:00Z", now)).toMatch(/already emailed today/);
    expect(resendProblem("2026-12-23T23:00:00Z", now)).toBeNull();
    expect(resendProblem(null, now)).toBeNull();
  });
  it("is open only after manager approval and before the distribution is finished", () => {
    expect(requestOpen({ managerApproved: false, status: "manager_approval" })).toBe(false);
    expect(requestOpen({ managerApproved: true, status: "manager_approval" })).toBe(true);
    expect(requestOpen({ managerApproved: true, status: "approved" })).toBe(true);
    expect(requestOpen({ managerApproved: true, status: "completed" })).toBe(false);
    expect(requestOpen({ managerApproved: true, status: "cancelled" })).toBe(false);
  });
  it("labels counts and outcomes in plain words", () => {
    expect(countLabel(4)).toBe("4 investors still need to provide information");
    expect(countLabel(1)).toBe("1 investor still needs to provide information");
    expect(outcomeLabel("opted_out")).toBe("Investor opted out of emails");
  });
});

describe("the sign-in a distribution line is read with", () => {
  const investments = [{ investor_user_id: "u1", investment_profile_id: "pr1" }, { investor_user_id: null, investment_profile_id: "pr2" }];
  it("uses the investment's sign-in when the line was recorded before the investor had one", () => {
    expect(currentLineLogin({ investor_user_id: null, investment_profile_id: "pr1" }, investments)).toBe("u1");
  });
  it("keeps the line's own sign-in and never guesses between two", () => {
    expect(currentLineLogin({ investor_user_id: "u9", investment_profile_id: "pr1" }, investments)).toBe("u9");
    expect(currentLineLogin({ investor_user_id: null, investment_profile_id: "pr2" }, investments)).toBeNull();
    expect(currentLineLogin({ investor_user_id: null, investment_profile_id: "pr1" }, [...investments, { investor_user_id: "u2", investment_profile_id: "pr1" }])).toBeNull();
  });
});
