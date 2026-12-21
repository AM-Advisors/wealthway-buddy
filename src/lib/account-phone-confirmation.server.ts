/**
 * Phone confirmation code: the fallback when a person's mail provider refuses the confirmation email. Server-only.
 * Staff with access rights issue a short-lived, single-use code and read it to the person by phone.
 * The person confirms with three things together: their login email, the password they chose, and the code.
 * Staff never hold anything that can sign in, and the code alone confirms nothing.
 */
import { PHONE_CODE_FAILED, normalizePhoneCode, passwordProof, phoneCodeFromBytes, planPhoneCode } from "@/lib/account-confirmation-model";

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

async function hashCode(userId: string, code: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}:${code}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function newCode() {
  for (;;) {
    const code = phoneCodeFromBytes(crypto.getRandomValues(new Uint8Array(24)));
    if (code) return code;
  }
}

/** Staff: creates the code and returns it once, to be read aloud. Earlier unused codes for the account stop working. */
export async function issuePhoneCode(viewer: string, userId: string) {
  const { requireAccessManager } = await import("@/lib/user-access.server");
  const db = await requireAccessManager(viewer);
  const { data: auth, error } = await db.auth.admin.getUserById(userId);
  if (error) {
    console.error("[phone-confirmation] account lookup failed", error.message);
    throw new Error("The account could not be checked. Try again.");
  }
  if (!auth?.user) throw new Error("Account not found.");
  const plan = planPhoneCode(auth.user);
  if (!plan.ok) throw new Error(plan.error);
  const code = newCode();
  const now = new Date().toISOString();
  const { error: revokeError } = await db.from("account_confirmation_codes").update({ revoked_at: now }).eq("user_id", userId).is("used_at", null).is("revoked_at", null);
  if (revokeError) throw new Error("The code could not be created. Try again.");
  const { error: saveError } = await db.from("account_confirmation_codes").insert({ user_id: userId, email: plan.email, code_hash: await hashCode(userId, code), issued_by: viewer, expires_at: plan.expiresAt });
  if (saveError) {
    console.error("[phone-confirmation] save failed", saveError.message);
    throw new Error("The code could not be created. Try again.");
  }
  await db.from("user_access_events").insert({ subject_kind: "user", subject_id: userId, action: "phone_confirmation_code_issued", actor_id: viewer });
  return { code, expiresAt: plan.expiresAt };
}

/** Public: confirms the account only when email, password and code all match. Every failure gets the same answer. */
export async function confirmWithPhoneCode(input: { email: string; password: string; code: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const failed = { ok: false as const, error: PHONE_CODE_FAILED };
  const email = input.email.trim().toLowerCase();
  const code = normalizePhoneCode(input.code);
  if (!email || !code) return failed;
  const db = await admin();
  // Counts this try before anything is compared, so guesses are limited even when requests arrive together.
  const { data: claimed, error: claimError } = await db.rpc("claim_account_confirmation_attempt", { p_email: email });
  if (claimError) {
    console.error("[phone-confirmation] claim failed", claimError.message);
    return failed;
  }
  const row = (claimed ?? [])[0] as { id: string; user_id: string; code_hash: string } | undefined;
  if (!row || !sameText(row.code_hash, await hashCode(row.user_id, code))) return failed;

  const { data: auth } = await db.auth.admin.getUserById(row.user_id);
  const user = auth?.user;
  const banned = user?.banned_until ? Date.parse(user.banned_until) > Date.now() : false;
  if (!user || banned || String(user.email ?? "").toLowerCase() !== email) return failed;

  const { createClient } = await import("@supabase/supabase-js");
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  const visitor = createClient(process.env["SUPABASE_URL"]!, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: { fetch: (target, init) => {
      const h = new Headers(init?.headers);
      if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
      h.set("apikey", key);
      return fetch(target, { ...init, headers: h });
    } },
  });
  const signIn = await visitor.auth.signInWithPassword({ email, password: input.password });
  const proof = passwordProof({ errorCode: (signIn.error as { code?: string } | null)?.code ?? null, signedIn: Boolean(signIn.data?.session) });
  if (proof === "reject") return failed;
  const usedAt = new Date().toISOString();
  if (proof === "already_confirmed") {
    await visitor.auth.signOut();
    await db.from("account_confirmation_codes").update({ used_at: usedAt }).eq("id", row.id);
    return { ok: true };
  }
  // Single use: only the request that marks the code used may confirm the account.
  const { data: used } = await db.from("account_confirmation_codes").update({ used_at: usedAt }).eq("id", row.id).is("used_at", null).is("revoked_at", null).select("id, issued_by");
  if (!used?.length) return failed;
  const { error: confirmError } = await db.auth.admin.updateUserById(row.user_id, { email_confirm: true });
  if (confirmError) {
    console.error("[phone-confirmation] confirm failed", confirmError.message);
    return { ok: false, error: "Your account could not be confirmed just now. Ask Harmonious for a new code and try again." };
  }
  await db.from("user_access_events").insert({ subject_kind: "user", subject_id: row.user_id, action: "email_confirmed_with_phone_code", reason: "password and staff-issued code matched", actor_id: used[0].issued_by });
  return { ok: true };
}
