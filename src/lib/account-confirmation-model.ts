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
