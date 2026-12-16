import { LEAD_INTENTS } from "./marketing/site-config";
export const SALES_DEMO_CHANNEL = "C057JG718P4";
export type DemoDeliveryStatus = "sending" | "sent" | "failed" | "uncertain";
export type DemoDeliveryStore = {
  claim: (leadId: string, retry: boolean) => Promise<boolean>;
  finish: (leadId: string, status: DemoDeliveryStatus, ts?: string) => Promise<void>;
};
export function demoSlackMessage(intent: string) {
  const service = LEAD_INTENTS.find(i => i.value === intent)?.label ?? "Other";
  return { channel: SALES_DEMO_CHANNEL, text: `New website demo request\nRequested service: ${service}\n<https://ops.harmonious.co/ops/commercial#incoming-inquiries|Open incoming inquiries>`, unfurl_links: false, unfurl_media: false };
}
/** A transport timeout is ambiguous: never blindly resend an alert Slack may have accepted. */
export async function deliverDemoAlert(lead: { id: string; intent: string }, store: DemoDeliveryStore, send: (message: ReturnType<typeof demoSlackMessage>) => Promise<{ ok: boolean; ts?: string }>, retry = false) {
  if (!await store.claim(lead.id, retry)) return { status: "unchanged" as const };
  let result: { ok: boolean; ts?: string };
  try { result = await send(demoSlackMessage(lead.intent)); }
  catch { await store.finish(lead.id, "uncertain"); return { status: "uncertain" as const }; }
  const status = result.ok ? (result.ts ? "sent" : "uncertain") : "failed";
  await store.finish(lead.id, status, result.ts);
  return { status };
}
