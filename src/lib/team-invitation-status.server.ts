import { teamInvitationSummary, matchingTeamInvite, type TeamInvitationSummary } from "./team-invitation-status";
import type { EmailEvent } from "./investor-emails-model";

async function checked<T>(query: any): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error("Couldn't load invitation delivery. Please try again.");
  return data ?? [];
}
function receipt(row: any, email: string, kind: string) {
  try {
    const r = JSON.parse(row.reason ?? "{}");
    if (kind === "fund_team_members" && r.recipientEmail !== email.toLowerCase()) return null;
    return { ...row, sentAtKnown: r.sentAtKnown !== false, messageId: typeof r.messageId === "string" ? r.messageId : null };
  } catch { return null; }
}
export async function memberInvitationSummary(d: any, fundId: string, m: any): Promise<TeamInvitationSummary> {
  const email = String(m.email ?? "").toLowerCase();
  const invitations = email ? await checked<any>(d.from("fund_invitations").select("id, accepted_at, email, status").eq("offering_id", fundId).eq("invite_role", "fund_manager").ilike("email", email).order("created_at", { ascending: false }).limit(20)) : [];
  const targets = [{ kind: "fund_team_members", id: m.id }, ...invitations.map(i => ({ kind: "fund_invitations", id: i.id }))];
  const rows = await checked<any>(d.from("user_access_events").select("id, subject_kind, subject_id, reason, action, created_at").in("subject_kind", ["fund_team_members", "fund_invitations"]).in("subject_id", targets.map(t => t.id)).in("action", ["email_sent", "email_failed"]).order("created_at", { ascending: false }).limit(100));
  const latest = rows.filter(r => targets.some(t => t.kind === r.subject_kind && t.id === r.subject_id)).map(r => receipt(r, email, r.subject_kind)).find(Boolean);
  const events = latest?.messageId ? await checked<any>(d.from("email_tracking_events").select("event, occurred_at").eq("message_id", latest.messageId).order("occurred_at", { ascending: false }).limit(100)) : [];
  return teamInvitationSummary({ email: m.email, connected: Boolean(m.user_id), acceptedAt: invitations.find(i => i.status === "accepted" && i.accepted_at)?.accepted_at ?? null,
    sentAt: latest?.action === "email_sent" && latest.sentAtKnown ? latest.created_at : null, failed: latest?.action === "email_failed", recordedInviteAt: m.invited_at,
    events: events.map(e => ({ event: e.event, at: e.occurred_at } satisfies EmailEvent)) });
}

/** Authorized by the caller's exact-fund manage check. No sending and no access changes. */
export async function checkTeamInvitationDelivery(userId: string, fundId: string, memberId: string) {
  const { assertFund, db } = await import("./fund-tabs.server");
  await assertFund(userId, fundId);
  const d = await db();
  const members = await checked<any>(d.from("fund_team_members").select("id, email").eq("id", memberId).eq("offering_id", fundId).is("removed_at", null));
  const m = members[0];
  if (!m?.email) throw new Error("This team member has no email on file.");
  const funds = await checked<any>(d.from("offerings").select("name").eq("id", fundId));
  const fund = funds[0];
  if (!fund) throw new Error("That fund wasn't found.");
  const key = process.env["BREVO_API_KEY"], api = process.env["LOVABLE_API_KEY"];
  if (!key || !api) throw new Error("Email delivery lookup is not configured.");
  const end = new Date(), start = new Date(end.getTime() - 29 * 86400000);
  const relevant: any[] = [];
  for (let offset = 0; offset < 2000; offset += 200) {
    const qs = new URLSearchParams({ email: m.email, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10), limit: "200", offset: String(offset), sort: "desc" });
    const res = await fetch(`https://connector-gateway.lovable.dev/brevo/smtp/statistics/events?${qs}`, { headers: { Authorization: `Bearer ${api}`, "X-Connection-Api-Key": key } });
    if (!res.ok) { const body = await res.text(); console.error(`[team-invite] delivery lookup [${res.status}]: ${body}`); throw new Error(`Email delivery check failed (${res.status}). Please try again.`); }
    const batch = ((await res.json()) as any).events ?? [];
    relevant.push(...batch.filter((e: any) => matchingTeamInvite(e, m.email, fund.name) && typeof e.messageId === "string" && Number.isFinite(Date.parse(e.date))));
    if (batch.length < 200) break;
    if (offset === 1800) throw new Error("Too much email history to check safely. Please try again later.");
  }
  const first = new Map<string, any>();
  for (const e of relevant) {
    const current = first.get(e.messageId);
    const isSend = e.event === "requests" || e.event === "request";
    const currentIsSend = current?.event === "requests" || current?.event === "request";
    if (!current || (isSend && !currentIsSend) || (isSend === currentIsSend && e.date < current.date)) first.set(e.messageId, e);
    const event = ({ requests: "request", hardBounces: "hard_bounce", softBounces: "soft_bounce", clicks: "click" } as Record<string, string>)[e.event] ?? e.event;
    const at = new Date(e.date).toISOString();
    const { error } = await d.from("email_tracking_events").upsert({ message_id: e.messageId, event, occurred_at: at, dedupe_key: `${e.messageId}|${event}|${Math.floor(Date.parse(at) / 1000)}|${e.link ?? ""}` }, { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (error) throw new Error("Couldn't save the delivery report. Please try again.");
  }
  // Only import missing receipts; never replace a newer failure or a newer resend.
  const existing = await checked<any>(d.from("user_access_events").select("reason").eq("subject_kind", "fund_team_members").eq("subject_id", memberId).eq("action", "email_sent").order("created_at", { ascending: false }).limit(100));
  const known = new Set(existing.map(r => receipt(r, m.email.toLowerCase(), "fund_team_members")?.messageId));
  for (const [messageId, e] of first) if (!known.has(messageId)) {
    const { error } = await d.from("user_access_events").insert({ subject_kind: "fund_team_members", subject_id: memberId, actor_id: userId, action: "email_sent", created_at: new Date(e.date).toISOString(), reason: JSON.stringify({ version: 1, provider: "brevo", messageId, recipientEmail: m.email.toLowerCase(), kind: "Invitation", source: "provider_lookup", sentAtKnown: e.event === "request" || e.event === "requests" }) });
    if (error) throw new Error("Couldn't save invitation history. Please try again.");
  }
  const { error } = await d.from("offering_audit_events").insert({ offering_id: fundId, actor_id: userId, event_type: "team_invitation_delivery_checked", summary: "Team invitation delivery checked", changes: { memberId, messages: first.size } });
  if (error) throw new Error("Couldn't record the delivery check. Please try again.");
  return { messages: first.size };
}
