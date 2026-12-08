/**
 * One approval, preparer allowed. Callers check the approver's rights FIRST;
 * selfApprove is reached only when the sole blocker is "you prepared this".
 * It records an append-only self_approval_overrides row (which DB
 * segregation-of-duties triggers honor for 5 minutes via sod_override_active)
 * and returns true. Never grants rights by itself.
 */
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

export async function isSuperAdmin(userId: string): Promise<boolean> {
  const { data } = await (await admin()).from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle();
  return !!data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Records that an authorized person approved their own work. Always true once recorded. */
export async function selfApprove(userId: string, action: string, recordIds: Array<string | null | undefined>, reason?: string): Promise<boolean> {
  const ids = recordIds.filter((x): x is string => !!x && UUID.test(String(x)));
  const { error } = await (await admin()).from("self_approval_overrides").insert({
    user_id: userId,
    action,
    record_ids: ids,
    reason: (reason ?? "").trim() || "Self-approved by an authorized preparer",
  });
  if (error) throw new Error("Could not record this approval. Try again.");
  return true;
}
