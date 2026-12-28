/**
 * Sweep: posts one #operations Slack notice per fund (or client) for items newly waiting on a
 * Harmonious review/approval (any workflow in the Operations work queue).
 * Best-effort, once per item; the first run records the existing backlog
 * silently so Slack isn't flooded.
 */
export type AlertableItem = { id: string; title: string; reason?: string | null; requiredAction: string; fundId?: string | null; clientId?: string | null; recordType?: string; submittedBy?: string | null };

export const ALERT_HEADING = "Action required";

/** Groups new items by fund (else client) so one Slack message covers each place. Pure, for tests. */
export function groupAlerts<T extends Pick<AlertableItem, "fundId" | "clientId">>(items: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const i of items) {
    const k = i.fundId ? `fund:${i.fundId}` : i.clientId ? `client:${i.clientId}` : "none";
    const g = groups.get(k);
    if (g) g.push(i); else groups.set(k, [i]);
  }
  return [...groups.values()];
}

/** One title for a group: the single item's title, or a tally per kind of work. Pure, for tests. */
export function bundleTitle(items: Pick<AlertableItem, "title" | "reason" | "requiredAction">[]): string {
  const first = items[0];
  if (items.length === 1 && first) return alertTitle(first);
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.title, (counts.get(i.title) ?? 0) + 1);
  const verb = items.some((i) => i.requiredAction === "approve") ? "Approval needed" : "Review needed";
  const lines = [...counts].map(([t, n]) => `• ${n} × ${t}`);
  return `${verb}: ${items.length} items\n${lines.join("\n")}`;
}

/** Pure, for tests. */
export function alertTitle(i: Pick<AlertableItem, "title" | "reason" | "requiredAction">) {
  const base = `${i.requiredAction === "approve" ? "Approval needed" : "Review needed"}: ${i.title}`;
  const reason = (i.reason ?? "").trim();
  if (!reason || reason.toLowerCase() === i.title.trim().toLowerCase()) return base;
  return `${base}\n${reason}`;
}

export async function runApprovalAlerts(): Promise<{ checked: number; sent: number; baseline: boolean }> {
  const db = (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
  const { pendingApprovalItemsForAlerts } = await import("@/lib/ops-work-queue.server");
  const { destinationFor } = await import("@/lib/ops-work-items");
  const items = await pendingApprovalItemsForAlerts(db);
  const keys = items.map((i) => `approval_needed:${i.id}`);
  const { count } = await db.from("ops_slack_notifications").select("dedupe_key", { count: "exact", head: true }).eq("kind", "approval_needed");
  if (!count) {
    // First run: remember today's backlog without posting.
    const rows = keys.map((k) => ({ dedupe_key: k, kind: "approval_needed", status: "baseline" }));
    if (rows.length) await db.from("ops_slack_notifications").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
    else await db.from("ops_slack_notifications").upsert([{ dedupe_key: "approval_needed:__start", kind: "approval_needed", status: "baseline" }], { onConflict: "dedupe_key", ignoreDuplicates: true });
    return { checked: items.length, sent: 0, baseline: true };
  }
  const seen = new Set<string>();
  for (let i = 0; i < keys.length; i += 200) {
    const { data } = await db.from("ops_slack_notifications").select("dedupe_key").in("dedupe_key", keys.slice(i, i + 200));
    for (const r of data ?? []) seen.add(r.dedupe_key);
  }
  const { notifySubmission } = await import("@/lib/ops-slack-notify.server");
  const fresh = items.filter((i) => !seen.has(`approval_needed:${i.id}`));
  let sent = 0;
  for (const group of groupAlerts(fresh)) {
    if (sent >= 25) break;
    const paths = new Set(group.map((item) => {
      let path: string | null = null;
      try { const d = destinationFor(item as any) as any; path = typeof d === "string" ? d : null; } catch { path = null; }
      if (item.source === "onboarding.account_kyc") path = "/ops/security-compliance?section=overview";
      return path && path.startsWith("/") ? path : "/ops/queue";
    }));
    const path = paths.size === 1 ? [...paths][0]! : "/ops/queue";
    const head = group[0]!;
    if (group.length === 1) {
      await notifySubmission({ kind: "approval_needed", once: true, ref: head.id, heading: ALERT_HEADING, title: alertTitle(head), offeringId: head.fundId ?? null, clientId: head.clientId ?? null, submittedBy: head.submittedBy ?? null, path });
    } else {
      // Mark every item as announced first so none is posted again individually.
      const rows = group.map((i) => ({ dedupe_key: `approval_needed:${i.id}`, kind: "approval_needed", offering_id: i.fundId ?? null, client_id: i.clientId ?? null, status: "bundled" }));
      await db.from("ops_slack_notifications").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true });
      await notifySubmission({ kind: "approval_bundle", once: true, ref: `${head.fundId ?? head.clientId ?? "none"}:${group.map((i) => i.id).sort().join(",").length}:${Date.now()}`, heading: ALERT_HEADING, automatic: true, title: bundleTitle(group), offeringId: head.fundId ?? null, clientId: head.clientId ?? null, path });
    }
    sent += 1;
  }
  return { checked: items.length, sent, baseline: false };
}
