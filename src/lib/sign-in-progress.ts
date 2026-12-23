/**
 * What a sign-in page shows while someone is signing in. Presentation only:
 * it never decides who is signed in or where they may go.
 */

export type SignInPending = "google" | "email" | null;
export type SignInView = "form" | "progress" | "stalled";

/** How long a step may run before the page stops waiting silently. */
export const SIGN_IN_STALL_MS = 12_000;

/** True when the address shows a completed Google return still being processed. */
export function isOAuthReturn(hash: string, search: string): boolean {
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  if (fragment.has("error")) return false;
  if (fragment.has("access_token")) return true;
  const query = new URLSearchParams(search);
  if (query.has("error")) return false;
  return query.has("code");
}

export function signInView(state: {
  hasSession: boolean;
  returning: boolean;
  stalled: boolean;
}): SignInView {
  if (state.hasSession) return state.stalled ? "stalled" : "progress";
  return state.returning ? "progress" : "form";
}

export function stallMessage(step: "google" | "email" | "return"): string {
  if (step === "google") return "Google didn't open. Please try again, or use your email and password.";
  if (step === "email") return "Signing in took too long. Please check your connection and try again.";
  return "We couldn't finish signing you in with Google. Please try again.";
}

export function googleButtonLabel(pending: SignInPending): string {
  return pending === "google" ? "Redirecting to Google…" : "Continue with Google";
}

export function emailButtonLabel(pending: SignInPending, idle: string, working = "Signing in…"): string {
  return pending === "email" ? working : idle;
}
