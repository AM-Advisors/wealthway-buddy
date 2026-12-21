import { describe, expect, it } from "vitest";
import { planConfirmationResend } from "./account-confirmation-model";

const now = new Date("2026-12-21T23:00:00Z");
const redirect = "https://app.harmonious.co/onboarding/kyc";

describe("planConfirmationResend", () => {
  it("uses the exact login email for an active unconfirmed account", () => {
    expect(planConfirmationResend({ email: " Marty@Example.com ", email_confirmed_at: null }, redirect, now)).toEqual({
      ok: true,
      email: "marty@example.com",
      emailRedirectTo: redirect,
    });
  });

  it("refuses an account whose email is already confirmed", () => {
    expect(planConfirmationResend({ email: "marty@example.com", email_confirmed_at: "2026-12-21T22:00:00Z" }, redirect, now)).toEqual({
      ok: false,
      error: "This account's email is already confirmed.",
    });
  });

  it("refuses a suspended account", () => {
    expect(planConfirmationResend({ email: "marty@example.com", banned_until: "2026-12-22T00:00:00Z" }, redirect, now)).toEqual({
      ok: false,
      error: "Restore this account's access before sending a confirmation email.",
    });
  });

  it("refuses an account without a login email", () => {
    expect(planConfirmationResend({ email: null }, redirect, now)).toEqual({ ok: false, error: "This account has no email address." });
  });
});
