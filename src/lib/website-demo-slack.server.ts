import { deliverDemoAlert, SALES_DEMO_CHANNEL, type DemoDeliveryStore } from "./website-demo-slack";

async function slack(method: string, body: object): Promise<{ ok: boolean; ts?: string }> {
  if (process.env["VITEST"] || process.env["NODE_ENV"] === "test") throw new Error("Slack sending disabled in tests");
  const key = process.env["SLACK_API_KEY"], auth = process.env["LOVABLE_API_KEY"];
  if (!key || !auth) return { ok: false };
  const base = process.env["CONNECTOR_GATEWAY_BASE_URL"] ?? "https://connector-gateway.lovable.dev";
  const response = await fetch(`${base}/slack/api/${method}`, {
    method: "POST", headers: { Authorization: `Bearer ${auth}`, "X-Connection-Api-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  const text = await response.text();
  let data: { ok?: boolean; ts?: string; error?: string };
  try { data = JSON.parse(text); } catch { throw new Error("Slack response could not be confirmed"); }
  if (!response.ok || !data.ok) {
    console.error("Website demo Slack failed", response.status, data.error ?? "unknown");
    return { ok: false };
  }
  return { ok: true, ...(data.ts ? { ts: data.ts } : {}) };
}
export async function notifyWebsiteDemo(lead: { id: string; intent: string }, retry = false) {
  if (process.env["VITEST"] || process.env["NODE_ENV"] === "test") return { status: "disabled" as const };
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const store: DemoDeliveryStore = {
    async claim(leadId, isRetry) {
      if (isRetry) {
        const r = await db.from("website_demo_slack_deliveries").update({ status: "sending", updated_at: new Date().toISOString() }).eq("lead_id", leadId).eq("status", "failed").select("lead_id");
        if (r.error) throw new Error("Couldn't retry the Slack alert.");
        return !!r.data?.length;
      }
      const r = await db.from("website_demo_slack_deliveries").insert({ lead_id: leadId, status: "sending" });
      if (r.error?.code === "23505") return false;
      if (r.error) throw new Error("Couldn't record the Slack alert.");
      return true;
    },
    async finish(leadId, status, ts) {
      const r = await db.from("website_demo_slack_deliveries").update({ status, slack_ts: ts ?? null, updated_at: new Date().toISOString() }).eq("lead_id", leadId).eq("status", "sending");
      if (r.error) throw new Error("Couldn't record Slack delivery.");
    },
  };
  return deliverDemoAlert(lead, store, async message => {
    // Joining before the post ensures the existing bot can send to this public channel.
    const joined = await slack("conversations.join", { channel: SALES_DEMO_CHANNEL });
    if (!joined.ok) return { ok: false };
    return slack("chat.postMessage", message);
  }, retry);
}
