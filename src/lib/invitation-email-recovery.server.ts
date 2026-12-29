import { createHash } from "node:crypto";

export type InvitationRecoveryState = "active" | "sent" | "pending" | "failed" | "unavailable";
export const invitationReferenceHash = (reference: string) => createHash("sha256").update(reference).digest("hex");

type Prepared = { state: string; invitation?: any; onboardingId?: string | null };
type RecoveryDependencies = {
  prepare: (hash: string, attempt: string, token: string, fund: string | null) => Promise<Prepared>;
  current: (id: string) => Promise<any>;
  send: (invitation: any, onboardingId: string | null, key: string) => Promise<boolean>;
  finish: (id: string, attempt: string, hash: string, sent: boolean) => Promise<boolean>;
};

/** Possession of a reference allows emailing its recorded recipient, never investment access. */
export async function recoverInvitationWith(reference: string, fund: string | null, deps: RecoveryDependencies): Promise<{ state: InvitationRecoveryState }> {
  if (!/^[A-Za-z0-9]{16,64}$/.test(reference)) return { state: "unavailable" };
  const attempt = crypto.randomUUID();
  try {
    const prepared = await deps.prepare(invitationReferenceHash(reference), attempt, crypto.randomUUID().replace(/-/g, ""), fund);
    if (prepared.state !== "send") {
      return { state: ["active", "sent", "pending", "unavailable"].includes(prepared.state) ? prepared.state as InvitationRecoveryState : "failed" };
    }
    const inv = prepared.invitation;
    if (!inv?.id || !inv.token || !inv.email) return { state: "failed" };
    const hash = invitationReferenceHash(inv.token);
    // Recheck before sending; a revoked link or changed recipient is never revived.
    const current = await deps.current(inv.id);
    if (!current || current.token !== inv.token || current.email !== inv.email || ["revoked", "disabled", "declined", "cancelled"].includes(current.status)) return { state: "unavailable" };
    let sent = false;
    try { sent = await deps.send(current, prepared.onboardingId ?? null, `invitation-recovery:${inv.id}:${hash}`); }
    catch { /* The failed reservation is released below, without exposing service details. */ }
    const recorded = await deps.finish(inv.id, attempt, hash, sent);
    return { state: sent && recorded ? "sent" : "failed" };
  } catch {
    console.error("[invitation-recovery] recovery_failed");
    return { state: "failed" };
  }
}

export async function recoverInvitationEmail(reference: string, fund: string | null) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const d = supabaseAdmin as any;
  return recoverInvitationWith(reference, fund, {
    prepare: async (hash, attempt, token, exactFund) => {
      const { data, error } = await d.rpc("prepare_invitation_email_recovery", { p_reference_hash: hash, p_attempt_id: attempt, p_new_token: token, p_fund: exactFund });
      if (error) throw new Error("Recovery unavailable");
      return data;
    },
    current: async (id) => {
      const { data, error } = await d.from("fund_invitations").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error("Recovery unavailable");
      return data;
    },
    send: async (inv, onboardingId, key) => {
      const { data: fundRow, error } = await d.from("offerings").select("id,name").eq("id", inv.offering_id).maybeSingle();
      if (error || !fundRow) throw new Error("Recovery unavailable");
      const { sendOnboardInvitationEmail } = await import("@/lib/investor-onboarding.server");
      return sendOnboardInvitationEmail(inv, fundRow, inv.invited_by, onboardingId ? { onboardingId, fundNameAsSender: true } : undefined, { fundNameAsSender: true, recoveryKey: key });
    },
    finish: async (id, attempt, hash, sent) => {
      const { data, error } = await d.rpc("finish_invitation_email_recovery", { p_invitation_id: id, p_attempt_id: attempt, p_token_hash: hash, p_sent: sent });
      if (error) throw new Error("Recovery unavailable");
      return data === true;
    },
  });
}
