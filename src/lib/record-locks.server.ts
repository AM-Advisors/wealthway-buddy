/**
 * Saved-information locks. Routine fund setup corrections use one authorized
 * save. Authorized staff always use the canonical save directly. Protected
 * non-staff changes use a locked_edit_request reviewed through that same save.
 */
import { routineLockedEditAllowed } from "@/lib/routine-approval-policy";
import { EVERY_STAFF_ROLE } from "@/lib/staff-roles";
import { investorContactOnlyPayload, investorTaxIdOnlyPayload } from "@/lib/investor-record-model";

const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

export class PendingApproval extends Error {
  constructor(public requestId: string) {
    super(`This information is locked. Your change was sent for approval. Request ID: ${requestId}`);
  }
}

type Ctx = { supabase: any; userId: string; claims?: any };
type Action = { label: string; alwaysLocked?: boolean; key: (p: any) => string; apply: (ctx: Ctx, p: any) => Promise<unknown>; offering?: (p: any) => string | undefined };

const fundEngine = () => import("@/lib/fund-setup-canonical.server");
const p3 = () => import("@/lib/fund-setup-phase3.server");

export const LOCKED_ACTIONS: Record<string, Action> = {
  fund_fields: { label: "Fund details", key: (p) => `fund_fields:${p.offeringId}`, offering: (p) => p.offeringId, apply: async (c, p) => (await fundEngine()).saveFundSetupFields(c.userId, p) },
  legal_name: { label: "Fund legal name", key: (p) => `legal_name:${p.offeringId}`, offering: (p) => p.offeringId, apply: async (c, p) => (await fundEngine()).changeLegalName(c.userId, p) },
  economics: { label: "Fees & carried interest", key: (p) => `economics:${p.offeringId}`, offering: (p) => p.offeringId, apply: async (c, p) => (await fundEngine()).saveFundEconomics(c.userId, p) },
  ein: { label: "EIN", key: (p) => `ein:${p.offeringId}`, offering: (p) => p.offeringId, apply: async (c, p) => (await p3()).recordEin(c.supabase, c.userId, p) },
  administration: { label: "Administration & filings", key: (p) => `administration:${p.offeringId}`, offering: (p) => p.offeringId, apply: async (c, p) => (await p3()).saveAdministration(c.userId, p) },
  investor: { label: "Investor information", alwaysLocked: true, key: (p) => `investor:${p.onboardingId}`, apply: async (c, p) => (await import("@/lib/investor-record.server")).updateInvestorRecord(c.userId, { ...p, reason: p?.reason ?? "Approved locked edit" }) },
  client: { label: "Client information", alwaysLocked: true, key: (p) => `client:${p.clientId}`, apply: async (c, p) => (await import("@/lib/client-admin.server")).applyUpdateClient(c, p) },
};

function summarize(p: any): string {
  const { offeringId, onboardingId, clientId, ...rest } = p ?? {};
  return JSON.stringify(rest).slice(0, 600);
}

export async function investorWindowOpen(db: any, onboardingId: unknown): Promise<boolean> {
  if (typeof onboardingId !== "string") return false;
  const { data: row } = await db.from("investor_onboardings").select("id, offering_id, investment_profile_id, application_id, funding_status, funded_amount_cents, investor_reports_sent_at, stage, removed_at").eq("id", onboardingId).maybeSingle();
  if (!row || row.removed_at) return false;
  return (await import("@/lib/manager-edit-window.server")).investorEditWindow(row);
}

/** Contact-only corrections may bypass the old locked-edit queue; the canonical save still decides each field. */
async function investorContactCorrectionOpen(db: any, payload: any): Promise<boolean> {
  if (!investorContactOnlyPayload(payload) || typeof payload?.onboardingId !== "string") return false;
  const { data: row } = await db.from("investor_onboardings").select("id, person_id, investment_profile_id, removed_at").eq("id", payload.onboardingId).maybeSingle();
  if (!row || row.removed_at) return false;
  const personEdited = Object.values(payload.person ?? {}).some((value) => value !== undefined);
  const profileEdited = Object.values(payload.profile ?? {}).some((value) => value !== undefined);
  const { exclusiveRecord } = await import("@/lib/manager-edit-window.server");
  if (personEdited && !(await exclusiveRecord(row, "person_id"))) return false;
  if (profileEdited && !(await exclusiveRecord(row, "investment_profile_id"))) return false;
  if (payload.person?.email !== undefined && row.person_id) {
    const { data: person } = await db.from("persons").select("user_id").eq("id", row.person_id).maybeSingle();
    if (person?.user_id) return false;
  }
  return true;
}

/** A tax ID may be added after the edit window only when it is the sole change and no number exists. */
async function investorMissingTaxIdOpen(db: any, payload: any): Promise<boolean> {
  if (!investorTaxIdOnlyPayload(payload)) return false;
  const { data: row } = await db.from("investor_onboardings").select("id, investment_profile_id, removed_at").eq("id", payload.onboardingId).maybeSingle();
  if (!row || row.removed_at || !row.investment_profile_id) return false;
  const { data: profile } = await db.from("investment_profiles").select("id, tax_id_last4").eq("id", row.investment_profile_id).maybeSingle();
  return Boolean(profile && !profile.tax_id_last4);
}

/** Apply unlocked or routine authorized changes directly; queue only protected changes. */
export async function lockedSave<T>(actionKey: keyof typeof LOCKED_ACTIONS, ctx: Ctx, payload: any, apply: () => Promise<T>): Promise<T> {
  const a = LOCKED_ACTIONS[actionKey]!;
  const key = a.key(payload);
  // The canonical save still checks exact-record permissions and records changes.
  // Staff do not need a second locked-edit approval; other protected controls stay there.
  if (await (await import("@/lib/fund-tabs.server")).isStaff(ctx.userId)) return apply();
  const db = await admin();
  // Before any investor signature or capital, investor edits apply directly
  // (apply() still authorizes the caller and keeps shared-record review).
  if (actionKey === "investor" && await investorWindowOpen(db, payload?.onboardingId)) return apply();
  if (actionKey === "investor" && await investorMissingTaxIdOpen(db, payload)) return apply();
  if (actionKey === "investor" && await investorContactCorrectionOpen(db, payload)) return apply();
  const { data: lock } = await db.from("record_locks").select("resource_key").eq("resource_key", key).maybeSingle();
  if (!lock && !a.alwaysLocked) {
    const r = await apply();
    await db.from("record_locks").upsert({ resource_key: key, locked_by: ctx.userId }, { onConflict: "resource_key", ignoreDuplicates: true });
    return r;
  }
  if (routineLockedEditAllowed(String(actionKey))) return apply();
  const sa = await import("@/lib/self-approval.server");
  if (await sa.isSuperAdmin(ctx.userId) && await sa.selfApprove(ctx.userId, `locked_save_${String(actionKey)}`, [payload?.offeringId, payload?.onboardingId, payload?.clientId])) {
    return apply();
  }
  const { data: replaced } = await db.from("locked_edit_requests").update({ status: "withdrawn", decided_at: new Date().toISOString(), note: "Replaced by a newer request" })
    .eq("resource_key", key).eq("action", actionKey).eq("requested_by", ctx.userId).eq("status", "pending").select("id");
  await closeLockedEditTasks(db, ((replaced ?? []) as any[]).map((r) => r.id), ctx.userId, "cancelled", "Replaced by a newer request");
  const { data: req, error } = await db.from("locked_edit_requests")
    .insert({ resource_key: key, action: actionKey, summary: summarize(payload), payload, requested_by: ctx.userId })
    .select("id").single();
  if (error) throw new Error("Could not send your change for approval.");
  await db.from("staff_tasks").insert({
    title: `Approve locked edit: ${a.label}`,
    description: `A change to locked ${a.label.toLowerCase()} needs one explicit approval from an authorized Harmonious staff member. The preparer may approve it as a separate logged step. Review it in Operations → Locked edits. Request ${req.id}.`,
    priority: "high", team: "operations", responsibility_status: "HARMONIOUS_HANDLING", related_workflow_type: "locked_edit", related_workflow_id: req.id, source: "workflow", source_ref: `locked_edit:${req.id}`, created_by: ctx.userId, offering_id: a.offering?.(payload) ?? null, client_id: payload?.clientId ?? null,
  });
  const off = a.offering?.(payload);
  if (off) await (await import("@/lib/fund-change-notify.server")).notifyFundChange({ fundId: off, ref: req.id, title: "Saved fund information", status: "requested", actorId: ctx.userId });
  throw new PendingApproval(req.id);
}

async function closeLockedEditTasks(db: any, requestIds: string[], actorId: string, status: "done" | "cancelled", note: string) {
  if (!requestIds.length) return;
  const { data: tasks } = await db.from("staff_tasks").select("id, status")
    .eq("related_workflow_type", "locked_edit").in("related_workflow_id", requestIds).not("status", "in", "(done,cancelled)");
  const open = (tasks ?? []) as any[];
  if (!open.length) return;
  const now = new Date().toISOString();
  await db.from("staff_tasks").update({ status, completed_at: now, completion_note: note.slice(0, 500), updated_at: now })
    .in("id", open.map((t) => t.id));
  await db.from("staff_task_events").insert(open.map((t) => ({
    task_id: t.id, actor_user_id: actorId, kind: "source_closed",
    detail: { source: "locked_edit", status, note: note.slice(0, 500) },
  })));
}

async function assertApprover(userId: string) {
  const { isStaff } = await import("@/lib/fund-tabs.server");
  if (!(await isStaff(userId))) throw new Error("Only Harmonious staff can approve locked edits.");
}

export async function listLockedEdits(userId: string) {
  await assertApprover(userId);
  const db = await admin();
  // Exclude employees before the request limit, so old staff requests cannot crowd out client work.
  const staffIds = new Set<string>();
  let offset = 0;
  for (;;) {
    const { data: roles, error } = await db.from("user_roles").select("id, user_id").in("role", [...EVERY_STAFF_ROLE]).order("id").range(offset, offset + 199);
    if (error) throw new Error("Unable to check requesters. Please try again.");
    if (!roles?.length) break;
    for (const role of roles) staffIds.add(role.user_id);
    offset += roles.length;
  }
  let query = db.from("locked_edit_requests").select("id, action, resource_key, summary, payload, requested_by, status, created_at, decided_at, note");
  if (staffIds.size) query = query.not("requested_by", "in", `(${[...staffIds].join(",")})`);
  const { data, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(200);
  if (error) throw new Error("Unable to load change requests. Please try again.");
  const ids = [...new Set(((data ?? []) as any[]).map((r) => r.requested_by))];
  const { data: profs } = ids.length ? await db.from("profiles").select("user_id, legal_name, email").in("user_id", ids) : { data: [] };
  const names = new Map(((profs ?? []) as any[]).map((p) => [p.user_id, p.legal_name || p.email || "Unknown"]));
  const rows = (data ?? []) as any[];
  const onbIds = [...new Set(rows.map((r) => r.payload?.onboardingId).filter((x): x is string => typeof x === "string"))];
  const { data: onbs } = onbIds.length ? await db.from("investor_onboardings").select("id, offering_id, investment_profiles(display_label, legal_name)").in("id", onbIds) : { data: [] };
  const onbMap = new Map(((onbs ?? []) as any[]).map((o) => [o.id, o]));
  const offIds = [...new Set([...rows.map((r) => r.payload?.offeringId), ...((onbs ?? []) as any[]).map((o) => o.offering_id)].filter((x): x is string => typeof x === "string"))];
  const { data: offs } = offIds.length ? await db.from("offerings").select("id, name").in("id", offIds) : { data: [] };
  const offMap = new Map(((offs ?? []) as any[]).map((o) => [o.id, o.name]));
  const cliIds = [...new Set(rows.map((r) => r.payload?.clientId).filter((x): x is string => typeof x === "string"))];
  const { data: clis } = cliIds.length ? await db.from("clients").select("id, name, legal_name").in("id", cliIds) : { data: [] };
  const cliMap = new Map(((clis ?? []) as any[]).map((c) => [c.id, c.name || c.legal_name]));
  const { describeChanges } = await import("@/lib/locked-edit-format");
  return rows.map((r) => {
    const o = onbMap.get(r.payload?.onboardingId);
    const prof = Array.isArray(o?.investment_profiles) ? o.investment_profiles[0] : o?.investment_profiles;
    return {
      ...r, label: LOCKED_ACTIONS[r.action]?.label ?? r.action, requester: names.get(r.requested_by) ?? "Unknown", mine: r.requested_by === userId, payload: undefined,
      routine: routineLockedEditAllowed(String(r.action)),
      investorName: prof?.display_label || prof?.legal_name || null,
      fundName: offMap.get(r.payload?.offeringId ?? o?.offering_id) ?? null,
      clientName: cliMap.get(r.payload?.clientId) ?? null,
      changes: describeChanges(r.payload),
    };
  });
}

export async function decideLockedEdit(ctx: Ctx, input: { requestId: string; decision: "approve" | "reject"; note?: string | null | undefined }) {
  await assertApprover(ctx.userId);
  const db = await admin();
  const { data: req } = await db.from("locked_edit_requests").select("*").eq("id", input.requestId).maybeSingle();
  if (!req || !["pending", "failed"].includes(req.status)) throw new Error("This request is no longer waiting for review.");
  if (req.requested_by === ctx.userId && !routineLockedEditAllowed(String(req.action)) && !(await (await import("@/lib/self-approval.server")).selfApprove(ctx.userId, "locked_edit", [req.id]))) throw new Error("Someone other than the requester must approve this protected change.");
  const now = new Date().toISOString();
  if (input.decision === "reject") {
    await db.from("locked_edit_requests").update({ status: "rejected", decided_by: ctx.userId, decided_at: now, note: input.note ?? null }).eq("id", req.id).in("status", ["pending", "failed"]);
    await closeLockedEditTasks(db, [req.id], ctx.userId, "cancelled", input.note ?? "Change request rejected");
    const off = LOCKED_ACTIONS[req.action]?.offering?.(req.payload);
    if (off) await (await import("@/lib/fund-change-notify.server")).notifyFundChange({ fundId: off, ref: req.id, title: "Saved fund information", status: "rejected", actorId: ctx.userId });
    return { ok: true };
  }
  const a = LOCKED_ACTIONS[req.action];
  if (!a) throw new Error("Unknown change type.");
  try {
    await a.apply(ctx, req.payload);
  } catch (e) {
    await db.from("locked_edit_requests").update({ status: "failed", decided_by: ctx.userId, decided_at: now, note: (e as Error).message.slice(0, 500) }).eq("id", req.id);
    throw e;
  }
  await db.from("locked_edit_requests").update({ status: "approved", decided_by: ctx.userId, decided_at: now, note: input.note ?? null }).eq("id", req.id);
  await closeLockedEditTasks(db, [req.id], ctx.userId, "done", input.note ?? "Change approved and saved");
  await db.from("record_locks").upsert({ resource_key: req.resource_key, locked_by: ctx.userId }, { onConflict: "resource_key", ignoreDuplicates: true });
  const off = a.offering?.(req.payload);
  if (off) await (await import("@/lib/fund-setup-extras.server")).autoCompleteAfterSave({ offeringId: off });
  if (off) await (await import("@/lib/fund-change-notify.server")).notifyFundChange({ fundId: off, ref: req.id, title: "Saved fund information", status: "approved", actorId: ctx.userId });
  return { ok: true };
}
