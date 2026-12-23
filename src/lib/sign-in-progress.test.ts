import { describe, expect, it } from "vitest";

import { emailButtonLabel, googleButtonLabel, isOAuthReturn, signInView, stallMessage } from "@/lib/sign-in-progress";

describe("the loading message sits on the button that was clicked", () => {
  it("shows the Google message only on the Google button", () => {
    expect(googleButtonLabel("google")).toBe("Redirecting to Google…");
    expect(emailButtonLabel("google", "Sign in")).toBe("Sign in");
  });

  it("shows the email message only on the email button", () => {
    expect(emailButtonLabel("email", "Sign in")).toBe("Signing in…");
    expect(googleButtonLabel("email")).toBe("Continue with Google");
  });

  it("shows the normal labels when nothing is running", () => {
    expect(googleButtonLabel(null)).toBe("Continue with Google");
    expect(emailButtonLabel(null, "Sign in to my portal")).toBe("Sign in to my portal");
  });
});

describe("returning from Google shows the signing-in screen", () => {
  it("recognizes a completed return", () => {
    expect(isOAuthReturn("#access_token=abc&refresh_token=def", "")).toBe(true);
    expect(isOAuthReturn("", "?code=abc&next=%2Fhome")).toBe(true);
  });

  it("does not treat a cancelled or failed return, or a plain visit, as signing in", () => {
    expect(isOAuthReturn("#error=access_denied&error_description=cancelled", "")).toBe(false);
    expect(isOAuthReturn("", "?error=server_error&code=abc")).toBe(false);
    expect(isOAuthReturn("", "?next=%2Finvestments")).toBe(false);
    expect(isOAuthReturn("", "")).toBe(false);
  });

  it("replaces the form while the account is checked", () => {
    expect(signInView({ hasSession: false, returning: true, stalled: false })).toBe("progress");
    expect(signInView({ hasSession: true, returning: false, stalled: false })).toBe("progress");
    expect(signInView({ hasSession: false, returning: false, stalled: false })).toBe("form");
  });
});

describe("the page never hangs silently", () => {
  it("offers another try when opening the workspace stalls", () => {
    expect(signInView({ hasSession: true, returning: false, stalled: true })).toBe("stalled");
  });

  it("returns to the form when the return from Google never completes", () => {
    expect(signInView({ hasSession: false, returning: false, stalled: true })).toBe("form");
  });

  it("explains each stalled step", () => {
    expect(stallMessage("google")).toContain("Google didn't open");
    expect(stallMessage("email")).toContain("took too long");
    expect(stallMessage("return")).toContain("couldn't finish");
  });
});
