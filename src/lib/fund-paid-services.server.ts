/** Server-only reader and guard for a fund's paid areas (Taxes, Financial statements). Callers authorize the fund first. */
import { PAID_AREAS, lockedMessage, overrideReasonProblem, resolvePaidAccess, type PaidAccess, type PaidArea } from "@/lib/fund-paid-services";

async function db(): Promise<any> {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

const READ_FAILED = "This fund's services could not be checked. Please try again.";

export async function fundPaidAccess(fundId: string): Promise<PaidAccess> {
  const d = await db();
  const { entitledFeatures } = await import("@/lib/fund-calendar.server");
  const [features, selections, fundInvoices, fundLines, paidReports, overrides] = await Promise.all([
    entitledFeatures(d, fundId),
    d.from("client_service_selections").select("service_key, status, contracted_at").eq("offering_id", fundId).not("contracted_at", "is", null).neq("status", "removed"),
    d.from("invoices").select("id").eq("offering_id", fundId).eq("status", "paid"),
    d.from("invoice_lines").select("service_key, invoice_id").eq("offering_id", fundId).not("service_key", "is", null),
    d.from("fund_report_drafts").select("kind").eq("offering_id", fundId).not("payment_id", "is", null),
    d.from("fund_service_access_overrides").select("area, is_open, created_at").eq("offering_id", fundId),
  ]);
  // Fail closed: an unreadable list never opens a paid area.
  if (selections.error || fundInvoices.error || fundLines.error || paidReports.error || overrides.error) throw new Error(READ_FAILED);
  const paidInvoiceIds = new Set(((fundInvoices.data ?? []) as any[]).map((i) => String(i.id)));
  const lineInvoiceIds = [...new Set(((fundLines.data ?? []) as any[]).map((l) => String(l.invoice_id)))].filter((id) => !paidInvoiceIds.has(id));
  if (lineInvoiceIds.length) {
    const { data, error } = await d.from("invoices").select("id").in("id", lineInvoiceIds).eq("status", "paid");
    if (error) throw new Error(READ_FAILED);
    for (const i of (data ?? []) as any[]) paidInvoiceIds.add(String(i.id));
  }
  const paidKeys = ((fundLines.data ?? []) as any[]).filter((l) => paidInvoiceIds.has(String(l.invoice_id))).map((l) => String(l.service_key));
  // A line with no fund of its own belongs to this fund only when its invoice is this fund's.
  const ownPaidIds = ((fundInvoices.data ?? []) as any[]).map((i) => String(i.id));
  if (ownPaidIds.length) {
    const { data, error } = await d.from("invoice_lines").select("service_key").in("invoice_id", ownPaidIds).is("offering_id", null).not("service_key", "is", null);
    if (error) throw new Error(READ_FAILED);
    for (const l of (data ?? []) as any[]) paidKeys.push(String(l.service_key));
  }
  for (const r of (paidReports.data ?? []) as any[]) paidKeys.push(r.kind === "k1" ? "tax_k1" : r.kind === "nav" ? "nav_reporting" : r.kind === "financial_review" ? "financial_review" : "");
  return resolvePaidAccess({
    featureKeys: [...features.features],
    agreementServiceKeys: ((selections.data ?? []) as any[]).map((s) => String(s.service_key)),
    paidServiceKeys: paidKeys.filter(Boolean),
    overrides: (overrides.data ?? []) as any[],
  });
}

async function staff(uid: string) {
  return (await import("@/lib/fund-tabs.server")).isStaff(uid);
}

/** True when this person may read the area: Harmonious staff always (they prepare the work), anyone else only when it is open. */
export async function fundServiceOpenFor(uid: string, fundId: string, area: PaidArea): Promise<boolean> {
  if (await staff(uid)) return true;
  return (await fundPaidAccess(fundId))[area].open;
}

export async function assertFundServicePaid(uid: string, fundId: string, area: PaidArea): Promise<void> {
  if (!(await fundServiceOpenFor(uid, fundId, area))) throw new Error(lockedMessage(area));
}

/** Of these funds, the ones whose area is open (for people who are not Harmonious staff). */
export async function openFundIds(fundIds: readonly string[], area: PaidArea): Promise<string[]> {
  const out: string[] = [];
  for (const id of fundIds) if ((await fundPaidAccess(id))[area].open) out.push(id);
  return out;
}

/** What the fund screen shows: open or locked for everyone; how and the history for Harmonious only. */
export async function fundServiceAccessView(uid: string, fundId: string) {
  const isStaff = await staff(uid);
  const access = await fundPaidAccess(fundId);
  const areas = Object.fromEntries(PAID_AREAS.map((a) => [a, { open: access[a].open, source: isStaff ? access[a].source : null }])) as PaidAccess;
  if (!isStaff) return { staff: false, areas, history: [] as { area: PaidArea; open: boolean; reason: string; at: string; by: string }[] };
  const d = await db();
  const { data } = await d.from("fund_service_access_overrides").select("area, is_open, reason, actor_user_id, created_at").eq("offering_id", fundId).order("created_at", { ascending: false }).limit(50);
  const rows = (data ?? []) as any[];
  const ids = [...new Set(rows.map((r) => String(r.actor_user_id)))];
  const { data: people } = ids.length ? await d.from("profiles").select("user_id, legal_name, email").in("user_id", ids) : { data: [] };
  const names = new Map(((people ?? []) as any[]).map((p) => [String(p.user_id), String(p.legal_name || p.email || "Harmonious")]));
  return { staff: true, areas, history: rows.map((r) => ({ area: r.area as PaidArea, open: Boolean(r.is_open), reason: String(r.reason), at: String(r.created_at), by: names.get(String(r.actor_user_id)) ?? "Harmonious" })) };
}

/** Harmonious only: open or close an area for a fund with a reason. Adds to the history; never edits it. */
export async function setFundServiceAccess(uid: string, input: { fundId: string; area: PaidArea; open: boolean; reason: string }) {
  if (!(await staff(uid))) throw new Error("Only Harmonious can open a service for a fund.");
  const problem = overrideReasonProblem(input.reason);
  if (problem) throw new Error(problem);
  const d = await db();
  const { data: fund } = await d.from("offerings").select("id").eq("id", input.fundId).maybeSingle();
  if (!fund) throw new Error("That fund was not found.");
  const { error } = await d.from("fund_service_access_overrides").insert({ offering_id: input.fundId, area: input.area, is_open: input.open, reason: input.reason.trim(), actor_user_id: uid });
  if (error) throw new Error("Couldn't save this choice. Please try again.");
  return { ok: true };
}
