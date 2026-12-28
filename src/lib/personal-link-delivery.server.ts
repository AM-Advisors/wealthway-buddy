import { deliveryStatus, type EmailEvent } from "@/lib/investor-emails-model";
import type { InvitationDelivery } from "@/lib/personal-investment-link-model";

// Server-only. What the email provider reported about the latest invitation email for one investment.
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

async function latestInvitationSend(d: any, onboardingId: string) {
  const { data } = await d.from("investor_email_sends").select("message_id, recipient_email, outcome, sent_at").eq("onboarding_id", onboardingId).eq("kind", "invitation").order("sent_at", { ascending: false }).limit(1);
  return ((data ?? []) as any[])[0] ?? null;
}

/** Callers authorize. Provider-reported facts only. */
export async function personalLinkDelivery(onboardingId: string): Promise<InvitationDelivery | null> {
  const d = await admin();
  const send = await latestInvitationSend(d, onboardingId);
  if (!send) return null;
  const base = { recipient: (send.recipient_email as string | null) ?? null, sentAt: (send.sent_at as string | null) ?? null };
  if (send.outcome === "failed") return { ...base, label: "Not sent", tone: "bad", detail: null };
  if (!send.message_id) return { ...base, label: "No delivery report yet", tone: "neutral", detail: null };
  const { data: events } = await d.from("email_tracking_events").select("event, occurred_at, reason").eq("message_id", send.message_id).limit(200);
  const status = deliveryStatus(((events ?? []) as any[]).map((e) => ({ event: e.event, at: e.occurred_at, reason: e.reason } satisfies EmailEvent)));
  return { ...base, label: status.label, tone: status.tone, detail: status.tone === "bad" ? status.detail ?? null : null };
}

/** Ask the email provider about the latest invitation email, save what it reports, and return the status. No sending. */
export async function refreshPersonalLinkDelivery(userId: string, onboardingId: string) {
  const d = await admin();
  const { data: row } = await d.from("investor_onboardings").select("id, offering_id, removed_at").eq("id", onboardingId).maybeSingle();
  if (!row || row.removed_at) throw new Error("That investor record was not found.");
  const { investorDeskActor } = await import("@/lib/investor-onboarding.server");
  const actor = await investorDeskActor(userId, row.offering_id);
  const send = await latestInvitationSend(d, onboardingId);
  if (send?.message_id && send.outcome !== "failed") {
    const apiKey = process.env["LOVABLE_API_KEY"], providerKey = process.env["BREVO_API_KEY"];
    if (!apiKey || !providerKey) throw new Error("Email delivery lookup is not configured.");
    const qs = new URLSearchParams({ messageId: send.message_id, limit: "200", sort: "desc" });
    const res = await fetch(`https://connector-gateway.lovable.dev/brevo/smtp/statistics/events?${qs}`, { headers: { Authorization: `Bearer ${apiKey}`, "X-Connection-Api-Key": providerKey } });
    if (!res.ok) { const body = await res.text(); console.error(`[personal-link] delivery lookup [${res.status}]: ${body}`); throw new Error(`Email delivery check failed (${res.status}). Please try again.`); }
    const events = (((await res.json()) as any).events ?? []) as any[];
    let added = 0;
    for (const e of events) {
      if (e.messageId !== send.message_id || !Number.isFinite(Date.parse(e.date))) continue;
      const event = ({ requests: "request", hardBounces: "hard_bounce", softBounces: "soft_bounce", clicks: "click" } as Record<string, string>)[e.event] ?? e.event;
      const at = new Date(e.date).toISOString();
      const { error } = await d.from("email_tracking_events").insert({ message_id: e.messageId, event, occurred_at: at, dedupe_key: `${e.messageId}|${event}|${Math.floor(Date.parse(at) / 1000)}|${e.link ?? ""}`, reason: typeof e.reason === "string" ? e.reason.slice(0, 300) : null });
      if (!error) added++;
    }
    await d.from("investor_onboarding_events").insert({ onboarding_id: onboardingId, offering_id: row.offering_id, event: "email_delivery_lookup", detail: { messages: 1, newEvents: added, scope: "invitation" }, actor_user_id: actor.userId, actor_role: actor.isStaff ? "harmonious" : "manager" });
  }
  return { delivery: await personalLinkDelivery(onboardingId) };
}
