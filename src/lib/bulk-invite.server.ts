/**
 * "Invite everyone who still owes something": one manager action over the existing personal-link
 * sender. Authorization, recipient checks, renewal and logging stay in createPersonalLink /
 * sendPersonalLink; this only chooses who is eligible and reports what happened. Never automatic.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { INVITE_BATCH_SIZE, inviteDecision, invitePreview, type InviteCandidate } from "@/lib/bulk-invite-model";

const db = () => supabaseAdmin as any;

async function candidates(fundId: string, onlyIds?: string[]): Promise<InviteCandidate[]> {
  let q = db().from("investor_onboardings")
    .select("id, stage, investor_user_id, invitation_id, removed_at, merged_into_onboarding_id, is_test_investor, persons(email, legal_first_name, legal_last_name, preferred_name)")
    .eq("offering_id", fundId).order("id").limit(2000);
  if (onlyIds) q = q.in("id", onlyIds);
  const { data, error } = await q;
  if (error) throw new Error("This fund's investors couldn't be loaded. Try again.");
  const rows = (data ?? []) as any[];
  const ids = rows.map((r) => String(r.id));
  const invIds = [...new Set(rows.map((r) => r.invitation_id).filter(Boolean))] as string[];
  const invitations = new Map<string, any>();
  const summaries = new Map<string, any>();
  const lastSent = new Map<string, string>();
  for (let i = 0; i < invIds.length; i += 200) {
    const { data: inv } = await db().from("fund_invitations").select("id, status, last_sent_at").in("id", invIds.slice(i, i + 200));
    for (const v of (inv ?? []) as any[]) invitations.set(String(v.id), v);
  }
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [{ data: sums }, { data: sends }] = await Promise.all([
      db().from("onboarding_readiness_summaries").select("onboarding_id, close_ready, terminal, checklist").in("onboarding_id", chunk),
      db().from("investor_email_sends").select("onboarding_id, sent_at, outcome").in("onboarding_id", chunk).eq("kind", "invitation").order("sent_at", { ascending: false }).limit(2000),
    ]);
    for (const s of (sums ?? []) as any[]) summaries.set(String(s.onboarding_id), s);
    for (const s of (sends ?? []) as any[]) {
      if (s.outcome === "failed" || !s.sent_at) continue;
      const id = String(s.onboarding_id);
      if (!lastSent.has(id)) lastSent.set(id, String(s.sent_at));
    }
  }
  return rows.map((r) => {
    const p = r.persons ?? null;
    const inv = r.invitation_id ? invitations.get(String(r.invitation_id)) : null;
    const s = summaries.get(String(r.id));
    const list = Array.isArray(s?.checklist) ? (s.checklist as any[]) : null;
    // No saved progress yet means nothing has been done, so the investor still owes their steps.
    const owes = s?.terminal || s?.close_ready ? false : list ? list.some((i) => i?.waitingOn === "investor") : true;
    const sentTimes = [inv?.last_sent_at, lastSent.get(String(r.id))].filter(Boolean).map(String).sort();
    return {
      onboardingId: String(r.id),
      name: (p?.preferred_name || [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || "Unnamed investor") as string,
      hasEmail: Boolean(String(p?.email ?? "").trim()),
      connected: Boolean(r.investor_user_id),
      removed: Boolean(r.removed_at),
      merged: Boolean(r.merged_into_onboarding_id),
      testInvestor: Boolean(r.is_test_investor),
      stage: r.stage ?? null,
      invitationStatus: inv?.status ?? null,
      lastSentAt: sentTimes.length ? sentTimes[sentTimes.length - 1]! : null,
      owesInvestorStep: owes,
    };
  });
}

export async function inviteUnfinishedPreview(userId: string, fundId: string) {
  const { investorDeskActor } = await import("@/lib/investor-onboarding.server");
  await investorDeskActor(userId, fundId);
  return invitePreview(await candidates(fundId), Date.now());
}

export type InviteOutcome = { onboardingId: string; name: string; outcome: "sent" | "skipped" | "failed"; reason?: string };

/** One small batch. Eligibility is decided again here from current records, never from what the screen sent. */
export async function inviteUnfinishedBatch(userId: string, fundId: string, onboardingIds: string[]): Promise<InviteOutcome[]> {
  const { investorDeskActor, createPersonalLink, sendPersonalLink } = await import("@/lib/investor-onboarding.server");
  await investorDeskActor(userId, fundId);
  const ids = [...new Set(onboardingIds)].slice(0, INVITE_BATCH_SIZE);
  const current = await candidates(fundId, ids);
  const { data: linkRows } = await db().from("investor_onboardings").select("id, invitation_id").eq("offering_id", fundId).in("id", ids);
  const hasLink = new Map(((linkRows ?? []) as any[]).map((r) => [String(r.id), Boolean(r.invitation_id)]));
  const results: InviteOutcome[] = [];
  for (const id of ids) {
    const c = current.find((x) => x.onboardingId === id);
    if (!c) { results.push({ onboardingId: id, name: "Investor", outcome: "skipped", reason: "Not in this fund" }); continue; }
    const d = inviteDecision(c, Date.now());
    if (!d.send) { results.push({ onboardingId: id, name: c.name, outcome: "skipped", reason: d.group === "no_email" ? "No email on file" : d.reason }); continue; }
    try {
      if (!hasLink.get(id)) await createPersonalLink(userId, id);
      const sent = await sendPersonalLink(userId, id);
      results.push(sent.emailSent ? { onboardingId: id, name: c.name, outcome: "sent" } : { onboardingId: id, name: c.name, outcome: "failed", reason: "The email could not be sent. Try again later." });
    } catch (e) {
      console.error("[bulk-invite] send failed", e instanceof Error ? e.message : e);
      results.push({ onboardingId: id, name: c.name, outcome: "failed", reason: "The invitation could not be sent. Open this investor to check their invitation." });
    }
  }
  const sent = results.filter((r) => r.outcome === "sent").length;
  if (sent) {
    const { logFundAudit } = await import("@/lib/fund-audit.server");
    await logFundAudit(userId, { offeringId: fundId, eventType: "bulk_investor_invitations", summary: `Sent ${sent} investor invitation${sent === 1 ? "" : "s"}`, values: { requested: ids.length, sent } });
  }
  return results;
}
