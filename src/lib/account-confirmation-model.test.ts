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

import { PHONE_CODE_ALPHABET, formatPhoneCode, normalizePhoneCode, passwordProof, phoneCodeFromBytes, planPhoneCode } from "./account-confirmation-model";

describe("phone confirmation code", () => {
  it("builds an eight-character code that is easy to read aloud", () => {
    const code = phoneCodeFromBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(code).toBe("23456789");
    expect(PHONE_CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });

  it("skips bytes that would favor some characters and asks for more when short", () => {
    expect(phoneCodeFromBytes(new Uint8Array([255, 250, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(phoneCodeFromBytes(new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("22222222");
  });

  it("accepts the code however the person types it", () => {
    expect(normalizePhoneCode(" abcd-efgh ")).toBe("ABCDEFGH");
    expect(formatPhoneCode("ABCDEFGH")).toBe("ABCD EFGH");
  });

  it("issues a code only for an active unconfirmed account, valid for 30 minutes", () => {
    expect(planPhoneCode({ email: "Marty@Example.com" }, now)).toEqual({ ok: true, email: "marty@example.com", expiresAt: "2026-12-21T23:30:00.000Z" });
    expect(planPhoneCode({ email: "marty@example.com", email_confirmed_at: "2026-12-21T22:00:00Z" }, now).ok).toBe(false);
    expect(planPhoneCode({ email: "marty@example.com", banned_until: "2026-12-22T00:00:00Z" }, now)).toEqual({ ok: false, error: "Restore this account's access before giving a confirmation code." });
  });

  it("confirms only when the person's own password is correct", () => {
    expect(passwordProof({ errorCode: "email_not_confirmed", signedIn: false })).toBe("confirm");
    expect(passwordProof({ errorCode: "invalid_credentials", signedIn: false })).toBe("reject");
    expect(passwordProof({ errorCode: null, signedIn: false })).toBe("reject");
    expect(passwordProof({ errorCode: null, signedIn: true })).toBe("already_confirmed");
  });
});
