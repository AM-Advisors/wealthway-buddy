// Email verification as a full alternative to the authenticator app.
// Supabase Auth cannot raise a session to aal2 from an emailed code, so a
// passed email second step is recorded against the sign-in session id and every
// second-step check reads hasSecondStep() instead of the aal claim alone.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = () => supabaseAdmin as any;
/** Longest an email-verified session stays cleared (the session itself may end sooner). */
export const EMAIL_CLEARANCE_MS = 12 * 60 * 60_000;
export const EMAIL_RESEND_COOLDOWN_MS = 60_000;
export const MFA_LOGIN_PURPOSE = "mfa_login";

type Claims = { aal?: unknown; session_id?: unknown } | null | undefined;

function sessionIdOf(claims: Claims): string | null {
  const s = (claims as any)?.session_id;
  return typeof s === "string" && s.length > 0 ? s : null;
}

export async function grantEmailClearance(userId: string, claims: Claims) {
  const sid = sessionIdOf(claims);
  if (!sid) throw new Error("This sign-in session can't be confirmed. Sign in again.");
  const expires_at = new Date(Date.now() + EMAIL_CLEARANCE_MS).toISOString();
  const { error } = await db()
    .from("mfa_email_sessions")
    .upsert({ session_id: sid, user_id: userId, verified_at: new Date().toISOString(), expires_at });
  if (error) throw new Error(error.message);
}

export async function hasEmailClearance(userId: string, claims: Claims): Promise<boolean> {
  const sid = sessionIdOf(claims);
  if (!sid) return false;
  const { data } = await db()
    .from("mfa_email_sessions")
    .select("user_id, expires_at")
    .eq("session_id", sid)
    .maybeSingle();
  return !!data && data.user_id === userId && new Date(data.expires_at).getTime() > Date.now();
}

/** True when this session passed a second step: authenticator/passkey (aal2) or an emailed code. */
export async function hasSecondStep(userId: string, claims: Claims): Promise<boolean> {
  if ((claims as any)?.aal === "aal2") return true;
  return hasEmailClearance(userId, claims);
}

export async function getMfaPreference(userId: string): Promise<"totp" | "email" | null> {
  const { data } = await db().from("mfa_method_preferences").select("method").eq("user_id", userId).maybeSingle();
  return data?.method === "email" || data?.method === "totp" ? data.method : null;
}

export async function setMfaPreference(userId: string, method: "totp" | "email") {
  const { error } = await db()
    .from("mfa_method_preferences")
    .upsert({ user_id: userId, method, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Seconds left before another sign-in code may be sent (0 when allowed). */
export async function resendWaitSeconds(userId: string): Promise<number> {
  const { data } = await db()
    .from("mfa_fallback_codes")
    .select("created_at")
    .eq("user_id", userId)
    .eq("purpose", MFA_LOGIN_PURPOSE)
    .order("created_at", { ascending: false })
    .limit(1);
  const last = data?.[0]?.created_at ? new Date(data[0].created_at).getTime() : 0;
  return Math.max(0, Math.ceil((last + EMAIL_RESEND_COOLDOWN_MS - Date.now()) / 1000));
}
