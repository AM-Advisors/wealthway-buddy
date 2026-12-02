/**
 * Staff task tickets. Server-only. Any Harmonious staff member (except view-only Leadership)
 * may create a task and assign it to any staff member. Visibility: your own, ones you created,
 * your reporting line's, and all for leaders. Every change appends to staff_task_events.
 * Tasks never grant access or gate other work.
 */
import { viewerScope, isLeader, STAFF_ROLE_SET, TEAMS } from "@/lib/staff-directory.server";
import { canViewTask, actionAlertTarget } from "@/lib/team-work-model";
import { testStaffTask } from "@/lib/staff-task-queue";

export const TASK_STATUSES = ["open", "in_progress", "blocked", "done", "cancelled"] as const;
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

async function ctx(viewer: string) {
  const s = await viewerScope(viewer);
  const canWrite = s.roles.some((r) => r !== "leadership" && STAFF_ROLE_SET.includes(r));
  return { ...s, canWrite };
}

async function names(_db: any, ids: string[]) {
  const { loadAccountLabels } = await import("@/lib/profile-name.server");
  return loadAccountLabels(ids);
}

function taskVisible(t: any, viewer: string, s: Awaited<ReturnType<typeof ctx>>) {
  const teams = Object.entries(TEAMS).filter(([, team]) => team.roles.some((r) => s.roles.includes(r))).map(([key]) => key);
  return canViewTask(t, viewer, s.visible, s.leader || s.roles.includes("leadership"), teams);
}

async function checkedTask(viewer: string, id: string, s: Awaited<ReturnType<typeof ctx>>) {
  const { data: task, error } = await s.db.from("staff_tasks").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("This task couldn't load.");
  if (!task || !taskVisible(task, viewer, s)) throw new Error("Task not found or outside your work access.");
  return task;
}

export async function listTasks(viewer: string) {
  const scope = await ctx(viewer);
  const { db, staff, leader, roles, canWrite } = scope;
  const [open, closed] = await Promise.all([
    db.from("staff_tasks").select("*").not("status", "in", "(done,cancelled)").order("created_at", { ascending: false }).limit(2000),
    db.from("staff_tasks").select("*").in("status", ["done", "cancelled"]).order("created_at", { ascending: false }).limit(500),
  ]);
  if (open.error || closed.error) throw new Error("Tasks couldn't load.");
  const all = [...(open.data ?? []), ...(closed.data ?? [])] as any[];
  const seeAll = leader || roles.includes("leadership");
  const rows = all.filter((t) => taskVisible(t, viewer, scope));
  const nm = await names(db, [...staff.keys(), ...rows.map((r) => r.created_by), ...rows.map((r) => r.handoff_to_user_id), ...rows.map((r) => r.handoff_from_user_id)]);
  const clientIds = [...new Set(rows.map((r) => r.client_id).filter(Boolean))];
  const { data: cl } = clientIds.length ? await db.from("clients").select("id, name, is_test_demo").in("id", clientIds) : { data: [] };
  const cm = new Map(((cl ?? []) as any[]).map((c) => [c.id, c.name]));
  const fundIds = [...new Set(rows.map((r) => r.offering_id).filter(Boolean))];
  const invIds = [...new Set(rows.map((r) => r.related_investor_id).filter(Boolean))];
  const [{ data: funds }, { data: engs }, { data: invs }] = await Promise.all([
    fundIds.length ? db.from("offerings").select("id, name, is_demo").in("id", fundIds) : Promise.resolve({ data: [] }),
    fundIds.length ? db.from("service_engagements").select("fund_id, service_level, primary_administrator_user_id, relationship_lead_user_id, service_status").in("fund_id", fundIds).not("service_status", "in", "(CANCELLED,EXPIRED)") : Promise.resolve({ data: [] }),
    invIds.length ? db.from("investment_profiles").select("id, legal_name").in("id", invIds) : Promise.resolve({ data: [] }),
  ]);
  const fm = new Map(((funds ?? []) as any[]).map((f) => [f.id, f.name]));
  const demoFunds = new Set(((funds ?? []) as any[]).filter((f) => f.is_demo).map((f) => f.id));
  const em = new Map<string, any>(); for (const e of (engs ?? []) as any[]) if (!em.has(e.fund_id)) em.set(e.fund_id, e);
  const im = new Map(((invs ?? []) as any[]).map((i) => [i.id, i.legal_name]));
  const lockIds = [...new Set(rows.filter((r) => r.related_workflow_type === "locked_edit").map((r) => r.related_workflow_id).filter(Boolean))];
  const submissionIds = [...new Set(rows.filter((r) => r.related_workflow_type === "fund_manager_submission").map((r) => r.related_workflow_id).filter(Boolean))];
  const [{ data: lockRows }, { data: submissionRows }] = await Promise.all([
    lockIds.length ? db.from("locked_edit_requests").select("id, status").in("id", lockIds) : Promise.resolve({ data: [] }),
    submissionIds.length ? db.from("fund_manager_submissions").select("id, status").in("id", submissionIds) : Promise.resolve({ data: [] }),
  ]);
  const lockStatus = new Map(((lockRows ?? []) as any[]).map((r) => [r.id, String(r.status)]));
  const submissionStatus = new Map(((submissionRows ?? []) as any[]).map((r) => [r.id, String(r.status)]));
  const sourceOpen = (t: any): boolean | null => {
    if (t.related_workflow_type === "locked_edit") return ["pending", "failed"].includes(lockStatus.get(t.related_workflow_id) ?? "");
    if (t.related_workflow_type === "fund_manager_submission") return submissionStatus.get(t.related_workflow_id) === "submitted";
    return null;
  };
  return {
    viewer, canWrite, seeAll, partial: (open.data ?? []).length >= 2000 || (closed.data ?? []).length >= 500,
    staff: [...staff.keys()].map((id) => ({ id, name: nm.get(id) ?? "Staff member" })).sort((a, b) => a.name.localeCompare(b.name)),
    rows: rows.map((t) => ({ ...t, assigneeName: t.assignee_user_id ? nm.get(t.assignee_user_id) ?? "Staff member" : null, handoffToName: t.handoff_to_user_id ? nm.get(t.handoff_to_user_id) ?? "Staff member" : null, handoffFromName: t.handoff_from_user_id ? nm.get(t.handoff_from_user_id) ?? "Staff member" : null, creatorName: t.created_by ? nm.get(t.created_by) ?? "" : "", clientName: t.client_id ? cm.get(t.client_id) ?? null : null,
      fundName: t.offering_id ? fm.get(t.offering_id) ?? null : null,
      serviceLevel: t.offering_id ? em.get(t.offering_id)?.service_level ?? null : null,
      primaryAdministratorId: t.offering_id ? em.get(t.offering_id)?.primary_administrator_user_id ?? null : null,
      relationshipLeadId: t.offering_id ? em.get(t.offering_id)?.relationship_lead_user_id ?? null : null,
      investorName: t.related_investor_id ? im.get(t.related_investor_id) ?? null : null,
      sourceOpen: sourceOpen(t),
      isTestDemo: testStaffTask({ title: t.title, isTestDemo: Boolean(t.offering_id && demoFunds.has(t.offering_id)) || Boolean(t.client_id && (cl ?? []).find((c: any) => c.id === t.client_id)?.is_test_demo) }) })),
  };
}

const log = (db: any, task: string, actor: string, kind: string, detail: Record<string, unknown>) =>
  db.from("staff_task_events").insert({ task_id: task, actor_user_id: actor, kind, detail });

export async function createTask(viewer: string, d: { title: string; description?: string | null | undefined; priority: string; team?: string | null | undefined; assignee?: string | null | undefined; dueDate?: string | null | undefined }) {
  const { db, staff, canWrite } = await ctx(viewer);
  if (!canWrite) throw new Error("Your role can view tasks but not create them.");
  if (d.assignee && !staff.has(d.assignee)) throw new Error("Tasks can only be assigned to Harmonious staff.");
  const { data, error } = await db.from("staff_tasks").insert({
    title: d.title, description: d.description || null, priority: d.priority, team: d.team || null,
    assignee_user_id: d.assignee || null, due_date: d.dueDate || null, created_by: viewer,
  }).select("id").single();
  if (error) throw new Error(error.message);
  await log(db, data.id, viewer, "created", { assignee: d.assignee ?? null });
  return { id: data.id as string };
}

/** Bookkeeping Review: staff record what the client must provide, as a client-visible task on the fund. */
export async function createBookkeepingReviewRequest(viewer: string, d: { fundId: string; title: string; detail: string; dueOn: string | null }) {
  const { db, canWrite } = await ctx(viewer);
  if (!canWrite) throw new Error("Only Harmonious staff can request items for a bookkeeping review.");
  const { data: fund } = await db.from("offerings").select("id, client_id").eq("id", d.fundId).maybeSingle();
  if (!fund) throw new Error("Fund not found.");
  const { data, error } = await db.from("staff_tasks").insert({
    title: d.title, description: d.detail, priority: "normal", team: "finance", offering_id: d.fundId, client_id: fund.client_id ?? null,
    due_date: d.dueOn, created_by: viewer, source: "workflow", related_workflow_type: "bookkeeping_review",
    client_visibility: true, responsibility_status: "CLIENT_INFORMATION_REQUIRED", responsible_party_type: "CLIENT_INFORMATION",
    information_request_type: "bookkeeping_review", requested_information: d.detail,
  }).select("id").single();
  if (error) throw new Error(error.message);
  await log(db, data.id, viewer, "created", { bookkeeping_review: true });
  return { id: data.id as string };
}

/** The client says they've provided a requested item. Hands it back to Harmonious; never completes it. */
export async function markBookkeepingRequestProvided(viewer: string, d: { fundId: string; requestId: string; note: string }) {
  const { assertFund } = await import("@/lib/fund-tabs.server");
  await assertFund(viewer, d.fundId);
  const db = (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
  const { data: t } = await db.from("staff_tasks").select("id, status, responsibility_status")
    .eq("id", d.requestId).eq("offering_id", d.fundId).eq("related_workflow_type", "bookkeeping_review").eq("client_visibility", true).maybeSingle();
  if (!t) throw new Error("That request isn't on this fund.");
  if (t.status === "done" || t.status === "cancelled") throw new Error("This request is already closed.");
  if (t.responsibility_status !== "CLIENT_INFORMATION_REQUIRED") throw new Error("Harmonious already has this one.");
  const note = d.note.trim();
  const { error } = await db.from("staff_tasks").update({
    responsibility_status: "HARMONIOUS_HANDLING", responsible_party_type: "HARMONIOUS",
    responsibility_note_client: note ? `You said: ${note.slice(0, 1900)}` : "You marked this as provided.", updated_at: new Date().toISOString(),
  }).eq("id", d.requestId).eq("responsibility_status", "CLIENT_INFORMATION_REQUIRED");
  if (error) throw new Error(error.message);
  await log(db, d.requestId, viewer, "client_provided", { text: note.slice(0, 2000) });
  return { ok: true };
}

export async function updateTask(viewer: string, d: { id: string; status?: string | undefined; priority?: string | undefined; assignee?: string | null | undefined; team?: string | null | undefined; dueDate?: string | null | undefined; note?: string | null | undefined }) {
  const scope = await ctx(viewer);
  const { db, staff, canWrite, leader } = scope;
  if (!canWrite) throw new Error("Your role can view tasks but not change them.");
  const t = await checkedTask(viewer, d.id, scope);
  if (d.status && d.status !== t.status && (d.status === "done" || d.status === "blocked")) throw new Error(d.status === "done" ? "Use Complete and add a short note about what was done." : "Use Blocked and add the next action, target date and follow-up.");
  if (d.assignee !== undefined && t.assignee_user_id && d.assignee !== t.assignee_user_id && !leader) throw new Error("Use Hand off so the receiver can accept the task.");
  const patch: any = { updated_at: new Date().toISOString() };
  const changes: any = {};
  if (d.status && d.status !== t.status) { patch.status = d.status; patch.completed_at = d.status === "done" ? new Date().toISOString() : null; changes.status = [t.status, d.status]; }
  if (d.priority && d.priority !== t.priority) { patch.priority = d.priority; changes.priority = [t.priority, d.priority]; }
  if (d.assignee !== undefined && d.assignee !== t.assignee_user_id) {
    if (d.assignee && !staff.has(d.assignee)) throw new Error("Tasks can only be assigned to Harmonious staff.");
    patch.assignee_user_id = d.assignee; changes.assignee = [t.assignee_user_id, d.assignee];
  }
  if (d.dueDate !== undefined && d.dueDate !== t.due_date) { patch.due_date = d.dueDate || null; changes.due = [t.due_date, d.dueDate]; }
  if (d.team !== undefined && d.team !== t.team) {
    if (d.team && !Object.hasOwn(TEAMS, d.team)) throw new Error("Unknown task team.");
    patch.team = d.team; changes.team = [t.team, d.team];
  }
  if (Object.keys(changes).length) {
    const { error } = await db.from("staff_tasks").update(patch).eq("id", d.id);
    if (error) throw new Error(error.message);
    await log(db, d.id, viewer, "updated", changes);
  }
  if (d.note?.trim()) await log(db, d.id, viewer, "comment", { text: d.note.trim().slice(0, 4000) });
  return { ok: true };
}

export async function taskHistory(viewer: string, id: string) {
  const scope = await ctx(viewer);
  const { db } = scope;
  await checkedTask(viewer, id, scope);
  const { data, error } = await db.from("staff_task_events").select("*").eq("task_id", id).order("created_at");
  if (error) throw new Error("Task history couldn't load.");
  const rows = (data ?? []) as any[];
  const nm = await names(db, rows.map((r) => r.actor_user_id));
  return rows.map((r) => ({ id: r.id, kind: r.kind, detail: r.detail, at: r.created_at, who: nm.get(r.actor_user_id) ?? "System" }));
}

const THIRD = ["BANK","AUDITOR","TAX_PREPARER","ATTORNEY","CUSTODIAN","TRANSFER_AGENT","REGISTERED_AGENT","VALUATION_PROVIDER","ISSUER","OTHER"];

/** Manual responsibility correction — Harmonious staff with write access only; reason required and logged. */
export async function setResponsibility(viewer: string, d: {
  id: string; status: string; reason: string; responsibleUserId?: string | null | undefined; responsibleTeam?: string | null | undefined;
  waitingOnType?: string | null | undefined; waitingOnName?: string | null | undefined; relatedInvestorId?: string | null | undefined;
  noteInternal?: string | null | undefined; noteClient?: string | null | undefined; clientVisible?: boolean | undefined; slaDueDate?: string | null | undefined;
}) {
  const scope = await ctx(viewer);
  const { db, staff, canWrite } = scope;
  if (!canWrite) throw new Error("Only Harmonious staff can change who an item is waiting on.");
  const { asResponsibility } = await import("@/lib/responsibility");
  if (asResponsibility(d.status) !== d.status) throw new Error("Unknown responsibility status.");
  if (d.reason.trim().length < 5) throw new Error("Give a short reason for the change.");
  if (d.responsibleUserId && !staff.has(d.responsibleUserId)) throw new Error("Responsible person must be Harmonious staff.");
  if (d.waitingOnType && !THIRD.includes(d.waitingOnType)) throw new Error("Unknown third-party type.");
  const t = await checkedTask(viewer, d.id, scope);
  if (d.status === "COMPLETED" && !["done", "cancelled"].includes(t.status)) throw new Error("Mark the task Done to complete it.");
  if (d.status !== "COMPLETED" && ["done", "cancelled"].includes(t.status)) throw new Error("Reopen the task before changing who it is waiting on.");
  const patch: any = {
    responsibility_status: d.status, responsibility_manual: true, updated_at: new Date().toISOString(),
    waiting_on_type: d.status === "WAITING_ON_THIRD_PARTY" ? d.waitingOnType ?? null : null,
    waiting_on_name: ["WAITING_ON_THIRD_PARTY", "WAITING_ON_INVESTOR"].includes(d.status) ? d.waitingOnName?.trim() || null : null,
  };
  if (d.responsibleUserId !== undefined) patch.responsible_user_id = d.responsibleUserId;
  if (d.responsibleTeam !== undefined) patch.responsible_team = d.responsibleTeam;
  if (d.relatedInvestorId !== undefined) patch.related_investor_id = d.relatedInvestorId;
  if (d.noteInternal !== undefined) patch.responsibility_note_internal = d.noteInternal?.trim() || null;
  if (d.noteClient !== undefined) patch.responsibility_note_client = d.noteClient?.trim() || null;
  if (d.clientVisible !== undefined) patch.client_visibility = d.clientVisible;
  if (d.slaDueDate !== undefined) patch.sla_due_date = d.slaDueDate || null;
  const { error } = await db.from("staff_tasks").update(patch).eq("id", d.id);
  if (error) throw new Error(error.message);
  await log(db, d.id, viewer, "responsibility", { from: t.responsibility_status, to: d.status, reason: d.reason.trim().slice(0, 1000), manual: true, waiting_on: patch.waiting_on_name ?? patch.waiting_on_type ?? null });
  const { responsibilityAlerts } = await import("@/lib/responsibility");
  return { ok: true, alerts: responsibilityAlerts({ ...t, ...patch }, t.responsibility_status) };
}

/** Client-safe task list for one fund: only client-visible tasks, no internal notes or third-party names. */
export async function listClientFundTasks(viewer: string, fundId: string) {
  const { assertFund } = await import("@/lib/fund-tabs.server");
  await assertFund(viewer, fundId);
  const db = (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
  const { data } = await db.from("staff_tasks")
    .select("id, title, status, priority, due_date, sla_due_date, responsibility_status, waiting_on_type, responsibility_note_client, related_investor_id, approval_type, approval_amount, approval_due_date, information_request_type, requested_information, related_workflow_type, updated_at")
    .eq("offering_id", fundId).eq("client_visibility", true).order("due_date", { ascending: true, nullsFirst: false }).limit(500);
  const rows = (data ?? []) as any[];
  const invIds = [...new Set(rows.map((r) => r.related_investor_id).filter(Boolean))];
  const { data: invs } = invIds.length ? await db.from("investment_profiles").select("id, legal_name").in("id", invIds) : { data: [] };
  const im = new Map(((invs ?? []) as any[]).map((i) => [i.id, i.legal_name]));
  return rows.map(({ related_investor_id, ...r }) => ({ ...r, investorName: related_investor_id ? im.get(related_investor_id) ?? null : null }));
}

export { isLeader };

export const TASK_ACTIONS = ["request_handoff", "accept_handoff", "handoff_issue", "cancel_handoff", "block", "set_next", "complete"] as const;

/** Handoffs, blockers, next steps and completion. Rules and history are enforced in one database transaction. */
export async function transitionTask(viewer: string, d: { id: string; action: (typeof TASK_ACTIONS)[number]; payload?: Record<string, unknown> | undefined }) {
  const scope = await ctx(viewer);
  const { db, staff, canWrite } = scope;
  if (!canWrite) throw new Error("Your role can view tasks but not change them.");
  await checkedTask(viewer, d.id, scope);
  const payload = d.payload ?? {};
  if (d.action === "request_handoff" && !staff.has(String(payload["to"] ?? ""))) throw new Error("Tasks can only be handed to Harmonious staff.");
  if (d.action === "complete") {
    const { data: t } = await db.from("staff_tasks").select("related_workflow_type").eq("id", d.id).maybeSingle();
    if (t?.related_workflow_type === "software_issue") throw new Error("This task closes when its software issue passes retest and is resolved.");
  }
  const { error } = await db.rpc("staff_task_transition", { _task: d.id, _actor: viewer, _action: d.action, _payload: payload });
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** In-app alerts derived from current records: handoffs to accept, handoffs sent back, retests and fixes waiting on the viewer. */
export async function myActionAlerts(viewer: string) {
  const { db, roles } = await viewerScope(viewer);
  if (!roles.some((r) => STAFF_ROLE_SET.includes(r))) return { alerts: [] as any[] };
  const [toMe, backToMe, retest, fix] = await Promise.all([
    db.from("staff_tasks").select("id, title, handoff_from_user_id, handoff_requested_at").eq("handoff_to_user_id", viewer).not("status", "in", "(done,cancelled)").limit(100),
    db.from("staff_tasks").select("id, title, handoff_to_user_id, handoff_issue, updated_at").eq("handoff_from_user_id", viewer).not("handoff_to_user_id", "is", null).not("handoff_issue", "is", null).not("status", "in", "(done,cancelled)").limit(100),
    db.from("software_issues").select("id, title, updated_at").eq("retester_user_id", viewer).eq("stage", "deployed").limit(100),
    db.from("software_issues").select("id, title, stage, updated_at").eq("technical_owner_user_id", viewer).in("stage", ["reported", "retest_failed", "retest_passed"]).limit(100),
  ]);
  if (toMe.error || backToMe.error || retest.error || fix.error) throw new Error("Your alerts couldn't load.");
  const nm = await names(db, [...(toMe.data ?? []).map((t: any) => t.handoff_from_user_id), ...(backToMe.data ?? []).map((t: any) => t.handoff_to_user_id)]);
  const alerts = [
    ...((toMe.data ?? []) as any[]).map((t) => ({ id: `h:${t.id}`, kind: "handoff", title: t.title, detail: `${nm.get(t.handoff_from_user_id) ?? "A colleague"} handed this to you. Accept it or say what's missing.`, ...actionAlertTarget("handoff", t.id), at: t.handoff_requested_at })),
    ...((backToMe.data ?? []) as any[]).map((t) => ({ id: `m:${t.id}`, kind: "handoff_issue", title: t.title, detail: `${nm.get(t.handoff_to_user_id) ?? "The receiver"} needs more: ${t.handoff_issue}`, ...actionAlertTarget("handoff_issue", t.id), at: t.updated_at })),
    ...((retest.data ?? []) as any[]).map((i) => ({ id: `r:${i.id}`, kind: "retest", title: i.title, detail: "The fix is live. Retest it and record the result.", ...actionAlertTarget("retest", i.id), at: i.updated_at })),
    ...((fix.data ?? []) as any[]).map((i) => ({ id: `f:${i.id}`, kind: "fix", title: i.title, detail: i.stage === "retest_failed" ? "Retest failed. It's back with you." : i.stage === "retest_passed" ? "Retest passed. Resolve it to close the linked task." : "New issue assigned to you.", ...actionAlertTarget("fix", i.id), at: i.updated_at })),
  ].sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  return { alerts, partial: [toMe, backToMe, retest, fix].some((r) => (r.data ?? []).length >= 100) };
}
