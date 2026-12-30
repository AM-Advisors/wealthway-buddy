import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { payoutConfirmError, payoutLineBelongs, payoutWaitingPeriodWaived } from "./payout-details-confirm";

const base = { method: "phone_call", note: "Read back the last four digits", actorUserId: "manager-1", investorUserId: "investor-2", hasPending: true };

describe("confirming an investor's payout bank details", () => {
  it("accepts a chosen check and a written note", () => expect(payoutConfirmError(base)).toBeNull());
  it("never on your own investment", () => expect(payoutConfirmError({ ...base, investorUserId: "manager-1" })).toMatch(/your own investment/));
  it("needs details waiting to be confirmed", () => expect(payoutConfirmError({ ...base, hasPending: false })).toMatch(/no bank details waiting/i));
  it("needs how it was checked and what was checked", () => {
    expect(payoutConfirmError({ ...base, method: "" })).toMatch(/how you checked/);
    expect(payoutConfirmError({ ...base, note: "ok" })).toMatch(/at least 8 characters/);
  });
  it("works for an investor with no account yet", () => expect(payoutConfirmError({ ...base, investorUserId: null })).toBeNull());
});

describe("waiting period on replaced details", () => {
  const now = "2026-12-29T00:00:00.000Z";
  it("is lifted only by someone other than the person who entered them", () => {
    expect(payoutWaitingPeriodWaived({ coolingOffUntil: "2026-12-30T00:00:00Z", nowIso: now, enteredBy: "manager-1", confirmedBy: "manager-2" })).toBe(true);
    expect(payoutWaitingPeriodWaived({ coolingOffUntil: "2026-12-30T00:00:00Z", nowIso: now, enteredBy: "manager-1", confirmedBy: "manager-1" })).toBe(false);
  });
  it("does nothing when there is no waiting period left", () => {
    expect(payoutWaitingPeriodWaived({ coolingOffUntil: null, nowIso: now, enteredBy: "a", confirmedBy: "b" })).toBe(false);
    expect(payoutWaitingPeriodWaived({ coolingOffUntil: "2026-12-28T00:00:00Z", nowIso: now, enteredBy: "a", confirmedBy: "b" })).toBe(false);
  });
});

describe("authority stays on the exact fund", () => {
  const src = readFileSync("src/lib/payout-details-confirm.server.ts", "utf8");
  it("checks approval authority for the investor's own fund before reading anything", () => {
    expect(src).toMatch(/distributionAuthority\(userId, String\(ob\.offering_id\), "final_approve"\)/);
    expect(src.indexOf("distributionAuthority(")).toBeLessThan(src.indexOf('from("investor_payment_instructions")'));
  });
  it("reads only this fund's details and never sends or pays", () => {
    expect(src).toMatch(/offering_id\.eq\.\$\{ob\.offering_id\},offering_id\.is\.null/);
    expect(src).toMatch(/\.eq\("offering_id", ob\.offering_id\)/);
    expect(src).not.toMatch(/sendTemplateEmail|distribution_payments"\)\.insert/);
  });
  it("logs a self-approval when the same person entered the details", () => expect(src).toMatch(/selfApprove\(s\.actor\.userId, "payout_details_confirm"/));
});

describe("releasing a payment hold", () => {
  const src = readFileSync("src/lib/investor-info-confirmation.server.ts", "utf8");
  it("is open to the fund's own manager, with a reason, never on their own investment", () => {
    expect(src).not.toMatch(/only Harmonious can release this payment hold/);
    expect(src).toMatch(/overrideReasonProblem\(reason\)/);
    expect(src).toMatch(/ownInvestmentError\(actor\.userId, held\?\.investor_user_id/);
  });
});

describe("confirmed details reach the investor's distribution line", () => {
  const investment = { investorUserId: "login-1", profileId: "profile-1" };
  it("finds a line recorded before the investor had a sign-in", () => {
    expect(payoutLineBelongs({ investor_user_id: null, investment_profile_id: "profile-1" }, investment)).toBe(true);
  });
  it("never puts one account's details on the same person's other account", () => {
    expect(payoutLineBelongs({ investor_user_id: "login-1", investment_profile_id: "profile-2" }, investment)).toBe(false);
  });
  it("uses the sign-in only when the line carries no profile", () => {
    expect(payoutLineBelongs({ investor_user_id: "login-1", investment_profile_id: null }, investment)).toBe(true);
    expect(payoutLineBelongs({ investor_user_id: "login-2", investment_profile_id: null }, investment)).toBe(false);
    expect(payoutLineBelongs({ investor_user_id: null, investment_profile_id: null }, { investorUserId: null, profileId: "profile-1" })).toBe(false);
  });
});
