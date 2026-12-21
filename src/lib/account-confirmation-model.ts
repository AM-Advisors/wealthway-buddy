export type ConfirmationAccount = {
  email?: string | null;
  email_confirmed_at?: string | null;
  banned_until?: string | null;
};

export type ConfirmationResendPlan =
  | { ok: true; email: string; emailRedirectTo: string }
  | { ok: false; error: string };

/** Staff may resend only to the exact login address of an active, unconfirmed account. */
export function planConfirmationResend(account: ConfirmationAccount, emailRedirectTo: string, now = new Date()): ConfirmationResendPlan {
  const email = String(account.email ?? "").trim().toLowerCase();
  if (!email) return { ok: false, error: "This account has no email address." };
  if (account.email_confirmed_at) return { ok: false, error: "This account's email is already confirmed." };
  const bannedUntil = account.banned_until ? Date.parse(account.banned_until) : NaN;
  if (Number.isFinite(bannedUntil) && bannedUntil > now.getTime()) {
    return { ok: false, error: "Restore this account's access before sending a confirmation email." };
  }
  return { ok: true, email, emailRedirectTo };
}

/* ---------- Phone confirmation code: the fallback when the confirmation email cannot be delivered ---------- */

/** No 0/O, 1/I/L: the code is read aloud over the phone. */
export const PHONE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PHONE_CODE_LENGTH = 8;
export const PHONE_CODE_MINUTES = 30;
export const PHONE_CODE_MAX_TRIES = 5;
/** One answer for every failure, so the page never reveals which detail was wrong or whether an account exists. */
export const PHONE_CODE_FAILED = "Those details did not match. Check your email, password and code, or ask Harmonious for a new code.";

/** Turns random bytes into a code, skipping bytes that would favor some characters. Returns null when more bytes are needed. */
export function phoneCodeFromBytes(bytes: Uint8Array): string | null {
  const limit = 256 - (256 % PHONE_CODE_ALPHABET.length);
  let out = "";
  for (const b of bytes) {
    if (b >= limit) continue;
    out += PHONE_CODE_ALPHABET[b % PHONE_CODE_ALPHABET.length];
    if (out.length === PHONE_CODE_LENGTH) return out;
  }
  return null;
}

/** What the person typed, reduced to the characters a code can contain. */
export function normalizePhoneCode(input: string): string {
  return String(input ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
}

export function formatPhoneCode(code: string): string {
  return `${code.slice(0, 4)} ${code.slice(4)}`.trim();
}

/** Staff may issue a code only for the exact login of an active, unconfirmed account. */
export function planPhoneCode(account: ConfirmationAccount, now = new Date()): { ok: true; email: string; expiresAt: string } | { ok: false; error: string } {
  const plan = planConfirmationResend(account, "", now);
  if (!plan.ok) return { ok: false, error: plan.error.replace("sending a confirmation email", "giving a confirmation code") };
  return { ok: true, email: plan.email, expiresAt: new Date(now.getTime() + PHONE_CODE_MINUTES * 60_000).toISOString() };
}

/**
 * The person must also prove they know the password they chose. Sign-in answers "email not confirmed"
 * only after the password is correct, so that answer is the one that lets the code confirm the account.
 */
export function passwordProof(signIn: { errorCode?: string | null; signedIn: boolean }): "confirm" | "already_confirmed" | "reject" {
  if (signIn.signedIn) return "already_confirmed";
  return signIn.errorCode === "email_not_confirmed" ? "confirm" : "reject";
}
