import { SearchablePeoplePicker } from "@/components/ui/searchable-people-picker";
import { MyActionAlerts } from "@/components/my-action-alerts";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { LoadError } from "@/components/load-error";
import { PartialResultsNotice } from "@/components/partial-results-notice";
import { assignedToViewer, taskNeedsNext, taskFollowUpDue } from "@/lib/team-work-model";
import { actionableStaffTask, closedStaffTask, importedStaffReference, testStaffTask } from "@/lib/staff-task-queue";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getTasks, createTask, updateTask, getTaskHistory, setTaskResponsibility, transitionTask } from "@/lib/staff-tasks.functions";
import { ResponsibilityBadge, ResponsibilityFilter } from "@/components/responsibility-badge";
import { RESPONSIBILITY_LABEL, RESPONSIBILITY_STATUSES, THIRD_PARTY_TYPES, asResponsibility, daysOverdue, responsibilityCounts, waitingOnDetail, type ResponsibilityStatus } from "@/lib/responsibility";
import { titleCase } from "@/lib/service-engagement-labels";
import { AmPage } from "@/components/account-management-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { invalidateFundWork } from "@/components/fund-approvals";
import { TaskHandoffPanel } from "@/components/task-handoff-panel";

export const Route = createFileRoute("/_authenticated/ops/tasks")({
  validateSearch: (s: Record<string, unknown>) => ({ task: typeof s["task"] === "string" ? s["task"] : undefined }),
  head: () => ({ meta: [
    { title: "Tasks | Harmonious" },
    { name: "description", content: "Assign and track tasks for each Harmonious team member." },
    { property: "og:title", content: "Tasks | Harmonious" },
    { property: "og:description", content: "Team task tickets with owners, due dates and history." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: TasksPage,
});

const STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", blocked: "Blocked", done: "Done", cancelled: "Cancelled" };
const PRIORITY: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
const TEAMS: Record<string, string> = { operations: "Operations", finance: "Accounting & Finance", compliance: "Compliance", marketing: "Marketing", sales: "Sales" };
const UNASSIGNED = "__none";
const ALL = "__all";

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 w-44" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={ALL}>{`Any ${label.toLowerCase()}`}</SelectItem>{options.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
    </Select>
  );
}
type Tab = "mine" | "created" | "unassigned" | "all" | "done" | "needs_next" | "follow_up" | "imported";
/** Open tasks with no recorded next step, usually made before handoffs existed. Owner is the assignee, or the creator when unassigned. */
const needsNext = taskNeedsNext;

export function TasksPage() {
  const { task: selectedTask } = Route.useSearch();
  const load = useServerFn(getTasks);
  const q = useQuery({ queryKey: ["staff-tasks"], queryFn: () => load(), retry: false, refetchInterval: 60_000 });
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resp, setResp] = useState<ResponsibilityStatus | "ALL">("ALL");
  const [f, setF] = useState({ fund: ALL, level: ALL, admin: ALL, lead: ALL, team: ALL, due: ALL, owner: ALL });
  const d = q.data;
  const today = new Date().toLocaleDateString("en-CA");
  useEffect(() => {
    if (!selectedTask || !d) return;
    const selected = d.rows.find((t: any) => t.id === selectedTask);
    setTab(selected && closedStaffTask(selected) ? "done" : "all");
    setSearch(""); setResp("ALL");
    setF({ fund: ALL, level: ALL, admin: ALL, lead: ALL, team: ALL, due: ALL, owner: ALL });
    setOpenId(selectedTask);
  }, [selectedTask, Boolean(d)]);
  useEffect(() => { if (selectedTask && openId === selectedTask) document.getElementById(`task-${selectedTask}`)?.scrollIntoView({ block: "center" }); }, [selectedTask, openId, tab]);
  const nameOf = (id: string | null) => d?.staff.find((x: any) => x.id === id)?.name ?? "Staff member";
  const opt = (key: string) => [...new Set((d?.rows ?? []).map((t: any) => t[key]).filter(Boolean))] as string[];
  const rows = useMemo(() => {
    if (!d) return [];
    const s = search.toLowerCase();
    return d.rows.filter((t: any) => {
      if (testStaffTask(t)) return false;
      const closed = closedStaffTask(t);
      if (tab === "done" ? !closed : closed) return false;
      if (tab === "imported" ? !importedStaffReference(t) : importedStaffReference(t)) return false;
      if (tab === "needs_next" && !needsNext(t, d.viewer)) return false;
      if (tab === "follow_up" && !taskFollowUpDue(t, d.viewer, today)) return false;
      if (tab === "mine" && !assignedToViewer(t, d.viewer)) return false;
      if (tab === "created" && t.created_by !== d.viewer) return false;
      if (tab === "unassigned" && t.assignee_user_id) return false;
      if (resp !== "ALL" && asResponsibility(t.responsibility_status) !== resp) return false;
      if (f.fund !== ALL && t.offering_id !== f.fund) return false;
      if (f.level !== ALL && t.serviceLevel !== f.level) return false;
      if (f.admin !== ALL && t.primaryAdministratorId !== f.admin) return false;
      if (f.lead !== ALL && t.relationshipLeadId !== f.lead) return false;
      if (f.team !== ALL && t.team !== f.team) return false;
      if (f.owner === UNASSIGNED && t.assignee_user_id) return false;
      if (![ALL, UNASSIGNED].includes(f.owner) && t.assignee_user_id !== f.owner) return false;
      if (f.due === "overdue" && !daysOverdue(t)) return false;
      if (f.due === "week" && !(t.due_date && t.due_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10))) return false;
      if (f.due === "none" && t.due_date) return false;
      return !s || `${t.title} ${t.fundName ?? ""} ${t.waiting_on_name ?? ""} ${t.investorName ?? ""} ${t.description ?? ""} ${t.assigneeName ?? ""} ${t.clientName ?? ""}`.toLowerCase().includes(s);
    });
  }, [d, tab, search, resp, f, today]);
  const counts = useMemo(() => responsibilityCounts((d?.rows ?? []).filter((t: any) => tab === "done" ? closedStaffTask(t) : actionableStaffTask(t))), [d, tab]);
  const count = (f: (t: any) => boolean) => d?.rows.filter((t: any) => actionableStaffTask(t) && f(t)).length ?? 0;
  const importedCount = d?.rows.filter((t: any) => !closedStaffTask(t) && !testStaffTask(t) && importedStaffReference(t)).length ?? 0;

  return (
    <AmPage title="Tasks" intro="Live work appears here. Imported notices stay under Imported until someone owns or schedules them.">
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.error && <LoadError error={q.error} what="Tasks" onRetry={() => q.refetch()} />}
      {d && (<>
        <MyActionAlerts kinds={["handoff", "handoff_issue"]} />
        <PartialResultsNotice partial={d.partial} />
        {selectedTask && !d.rows.some((t: any) => t.id === selectedTask) && <p role="status" className="text-sm text-destructive">This task isn't in your available work. It may be outside your access or this list's read limit.</p>}
        <div className="flex flex-wrap gap-2">
          {d.canWrite && <Button size="sm" onClick={() => setShowNew((v) => !v)}>{showNew ? "Close new task" : "New task"}</Button>}
          <Button size="sm" variant="outline" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>Filters</Button>
          {(resp !== "ALL" || Object.values(f).some((v) => v !== ALL)) && <Button size="sm" variant="ghost" onClick={() => { setResp("ALL"); setF({ fund: ALL, level: ALL, admin: ALL, lead: ALL, team: ALL, due: ALL, owner: ALL }); }}>Clear filters</Button>}
        </div>
        {d.canWrite && showNew && <NewTask staff={d.staff} />}
        <div className="flex flex-wrap items-center gap-2">
          {([["mine", `My work (${count((t) => assignedToViewer(t, d.viewer))})`], ["follow_up", `Follow up due (${count((t) => taskFollowUpDue(t, d.viewer, today))})`], ["needs_next", `Needs next step (${count((t) => needsNext(t, d.viewer))})`], ["created", `I created (${count((t) => t.created_by === d.viewer)})`], ["unassigned", `Unassigned (${count((t) => !t.assignee_user_id)})`], ["all", `All open (${count(() => true)})`], ["imported", `Imported (${importedCount})`], ["done", "Done"]] as const).map(([k, l]) => (
            <Button key={k} size="sm" variant={tab === k ? "default" : "outline"} onClick={() => setTab(k)}>{l}</Button>
          ))}
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" className="ml-auto max-w-xs" />
          <FilterSelect label="Owner" value={f.owner} onChange={(v) => setF({ ...f, owner: v })} options={[[UNASSIGNED, "Unassigned"], ...d.staff.map((s) => [s.id, s.name] as [string, string])]} />
        </div>
        {showFilters && <><ResponsibilityFilter value={resp} onChange={setResp} counts={counts} />
        <div className="flex flex-wrap gap-2">
          <FilterSelect label="Fund" value={f.fund} onChange={(v) => setF({ ...f, fund: v })} options={opt("offering_id").map((id) => [id, d.rows.find((t: any) => t.offering_id === id)?.fundName ?? "Fund"])} />
          <FilterSelect label="Service level" value={f.level} onChange={(v) => setF({ ...f, level: v })} options={opt("serviceLevel").map((l) => [l, titleCase(l)])} />
          <FilterSelect label="Primary administrator" value={f.admin} onChange={(v) => setF({ ...f, admin: v })} options={opt("primaryAdministratorId").map((id) => [id, nameOf(id)])} />
          <FilterSelect label="Relationship lead" value={f.lead} onChange={(v) => setF({ ...f, lead: v })} options={opt("relationshipLeadId").map((id) => [id, nameOf(id)])} />
          <FilterSelect label="Team" value={f.team} onChange={(v) => setF({ ...f, team: v })} options={Object.entries(TEAMS)} />
          <FilterSelect label="Due date" value={f.due} onChange={(v) => setF({ ...f, due: v })} options={[["overdue", "Overdue"], ["week", "Due within 7 days"], ["none", "No due date"]]} />
        </div></>}
        <div className="rounded-lg border bg-card">
          {tab === "imported" && <p className="border-b p-3 text-sm text-muted-foreground">Imported history is not active work. Assign an owner or due date to move an item into the open queue.</p>}
          {tab === "needs_next" && <p className="border-b p-3 text-sm text-muted-foreground">These open tasks you own have no next action yet. Add one and a follow-up date so anyone can see what happens next.</p>}
          {tab === "needs_next" ? (rows.length ? rows.map((t: any) => <NextStepQuickForm key={t.id} t={t} />) : <p className="p-4 text-sm text-muted-foreground">{search || resp !== "ALL" || Object.values(f).some((v) => v !== ALL) ? "No tasks match these filters." : "No tasks needing a next step in this view."}</p>) :
          rows.length ? rows.map((t: any) => (
            <TaskRow key={t.id} t={t} staff={d.staff} viewer={d.viewer} seeAll={d.seeAll} canWrite={d.canWrite} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)} />
          )) : <p className="p-4 text-sm text-muted-foreground">No tasks here.</p>}
        </div>
      </>)}
    </AmPage>
  );
}

function NewTask({ staff }: { staff: { id: string; name: string }[] }) {
  const create = useServerFn(createTask);
  const qc = useQueryClient();
  const [title, setTitle] = useState(""); const [desc, setDesc] = useState("");
  const [assignee, setAssignee] = useState(UNASSIGNED); const [priority, setPriority] = useState("normal");
  const [team, setTeam] = useState("operations"); const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!title.trim()) { toast.error("Give the task a title."); return; }
    setBusy(true);
    try {
      await create({ data: { title, description: desc || null, priority: priority as any, team, assignee: assignee === UNASSIGNED ? null : assignee, dueDate: due || null } });
      toast.success("Task created."); setTitle(""); setDesc(""); setDue("");
      qc.invalidateQueries({ queryKey: ["staff-tasks"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-2 rounded-lg border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">New task</h2>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" aria-label="Task title" />
      <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Details (optional)" aria-label="Task details" rows={2} />
      <div className="flex flex-wrap gap-2">
        <SearchablePeoplePicker value={assignee} onValueChange={setAssignee}><SelectTrigger className="w-56" aria-label="Assign to"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={UNASSIGNED}>Unassigned</SelectItem>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></SearchablePeoplePicker>
        <Select value={team} onValueChange={setTeam}><SelectTrigger className="w-48" aria-label="Team"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(TEAMS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
        <Select value={priority} onValueChange={setPriority}><SelectTrigger className="w-32" aria-label="Priority"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(PRIORITY).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
        <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" className="w-44" />
        <Button onClick={submit} disabled={busy}>Create task</Button>
      </div>
    </section>
  );
}

function TaskRow({ t, staff, viewer, seeAll, canWrite, open, onToggle }: { t: any; staff: { id: string; name: string }[]; viewer: string; seeAll: boolean; canWrite: boolean; open: boolean; onToggle: () => void }) {
  const update = useServerFn(updateTask);
  const hist = useServerFn(getTaskHistory);
  const qc = useQueryClient();
  const h = useQuery({ queryKey: ["staff-task-history", t.id], queryFn: () => hist({ data: { id: t.id } }), enabled: open });
  const [note, setNote] = useState("");
  const overdueDays = daysOverdue(t);
  const waiting = waitingOnDetail(t, "internal", t.investorName);
  const save = async (patch: Record<string, unknown>) => {
    try {
      await update({ data: { id: t.id, ...patch } as any });
      qc.invalidateQueries({ queryKey: ["staff-tasks"] }); qc.invalidateQueries({ queryKey: ["staff-task-history", t.id] });
      if (t.offering_id) invalidateFundWork(qc, t.offering_id);
      if (t.related_workflow_type === "fund_service_request") qc.invalidateQueries({ queryKey: ["fund-request", t.related_workflow_id] });
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div id={`task-${t.id}`} className="border-b p-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onToggle} aria-expanded={open} className="h-auto min-w-0 flex-1 justify-start whitespace-normal p-0 text-left"><span className="block w-full">
          <div className="flex flex-wrap items-center gap-2"><span className="truncate font-medium text-foreground">{t.title}</span><ResponsibilityBadge status={t.responsibility_status} /></div>
          {waiting && <div className="text-xs text-foreground">{RESPONSIBILITY_LABEL[asResponsibility(t.responsibility_status)]}: {waiting}</div>}
          <div className="text-xs text-muted-foreground">
            {t.assigneeName ?? "Unassigned"}{t.handoff_to_user_id ? ` → awaiting ${t.handoffToName}` : ""}{t.next_action ? ` · next: ${t.next_action}` : ""}{t.follow_up_date ? ` · follow up ${t.follow_up_date}` : ""}{t.team ? ` · ${TEAMS[t.team] ?? t.team}` : ""}{t.fundName ? ` · ${t.fundName}` : t.clientName ? ` · ${t.clientName}` : ""}
            {t.due_date ? ` · due ${new Date(t.due_date + "T00:00:00").toLocaleDateString()}` : ""}
          </div>
        </span></Button>
        {overdueDays > 0 && <Badge variant="destructive">Overdue {overdueDays}d</Badge>}
        {(t.priority === "high" || t.priority === "urgent") && <Badge variant="destructive">{PRIORITY[t.priority]}</Badge>}
        {canWrite ? (<>
          <SearchablePeoplePicker value={t.assignee_user_id ?? UNASSIGNED} onValueChange={(v) => save({ assignee: v === UNASSIGNED ? null : v })} disabled={!!t.assignee_user_id && !seeAll}>
            <SelectTrigger className="h-8 w-44" aria-label="Assignee"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={UNASSIGNED}>Unassigned</SelectItem>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </SearchablePeoplePicker>
          <Select value={t.status} onValueChange={(v) => save({ status: v })}>
            <SelectTrigger className="h-8 w-36" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(STATUS).filter(([k]) => (k !== "done" && k !== "blocked") || k === t.status).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </>) : <Badge variant="secondary">{STATUS[t.status]}</Badge>}
      </div>
      {open && (
        <div className="mt-3 space-y-3 rounded-md bg-muted/40 p-3 text-sm">
          <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
            {([["Fund", t.fundName ?? " · "], ["Status", STATUS[t.status]], ["Responsibility", RESPONSIBILITY_LABEL[asResponsibility(t.responsibility_status)] + (t.responsibility_manual ? " (set manually)" : "")],
              ["Owner", t.responsible_user_id ? staff.find((x) => x.id === t.responsible_user_id)?.name ?? "Staff member" : t.assigneeName ?? "Unassigned"],
              ["Due", t.due_date ?? " · "], ["SLA due", t.sla_due_date ?? " · "], ["Waiting on", waiting ?? " · "], ["Client can see", t.client_visibility ? "Yes" : "No (internal)"],
              ["Related workflow", t.related_workflow_type ?? " · "]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="text-foreground">{v}</dd></div>
            ))}
          </dl>
          {t.responsibility_note_internal && <p className="text-xs text-foreground"><span className="font-medium">Internal note:</span> {t.responsibility_note_internal}</p>}
          {t.responsibility_note_client && <p className="text-xs text-foreground"><span className="font-medium">Client note:</span> {t.responsibility_note_client}</p>}
          {t.description && <p className="whitespace-pre-wrap text-foreground">{t.description}</p>}
          {canWrite && <TaskHandoffPanel t={t} viewer={viewer} staff={staff} />}
          {canWrite && <details><summary className="cursor-pointer text-sm font-medium">More task details</summary><div className="mt-3 space-y-3">
          {!["done", "cancelled"].includes(t.status) && <ResponsibilityEditor t={t} staff={staff} />}
          {(
            <div className="flex flex-wrap gap-2">
              <Select value={t.priority} onValueChange={(v) => save({ priority: v })}><SelectTrigger className="h-8 w-32" aria-label="Priority"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(PRIORITY).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
              <Select value={t.team ?? UNASSIGNED} onValueChange={(v) => save({ team: v === UNASSIGNED ? null : v })}><SelectTrigger className="h-8 w-48" aria-label="Receiving team"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={UNASSIGNED}>Unassigned</SelectItem>{Object.entries(TEAMS).filter(([key]) => t.related_workflow_type !== "fund_service_request" || key !== "marketing").map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
              <Input type="date" defaultValue={t.due_date ?? ""} onBlur={(e) => e.target.value !== (t.due_date ?? "") && save({ dueDate: e.target.value || null })} aria-label="Due date" className="h-8 w-44" />
            </div>
          )}
          </div></details>}
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">History</div>
            {h.isError && <LoadError error={h.error} what="Task history" onRetry={() => h.refetch()} />}
            <ul className="space-y-1">
              {(h.data ?? []).map((e: any) => (
                <li key={e.id} className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{e.who}</span> {e.kind === "comment" ? `: ${e.detail.text}` : e.kind === "created" ? "created this task" : e.kind === "responsibility" ? `changed responsibility from ${RESPONSIBILITY_LABEL[asResponsibility(e.detail.from)]} to ${RESPONSIBILITY_LABEL[asResponsibility(e.detail.to)]}${e.detail.reason ? ` — ${e.detail.reason}` : ""}` : `changed ${Object.keys(e.detail).join(", ")}`} · {new Date(e.at).toLocaleString()}</li>
              ))}
              {h.data && !h.data.length && <li className="text-xs text-muted-foreground">No history yet.</li>}
            </ul>
          </div>
          {canWrite && (
            <div className="flex gap-2">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a comment" aria-label="Comment" className="h-8" />
              <Button size="sm" variant="outline" onClick={async () => { if (note.trim()) { await save({ note }); setNote(""); } }}>Comment</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ResponsibilityEditor({ t, staff }: { t: any; staff: { id: string; name: string }[] }) {
  const set = useServerFn(setTaskResponsibility);
  const qc = useQueryClient();
  const [v, setV] = useState({
    status: asResponsibility(t.responsibility_status) as string, owner: t.responsible_user_id ?? UNASSIGNED,
    type: t.waiting_on_type ?? UNASSIGNED, name: t.waiting_on_name ?? "", internal: t.responsibility_note_internal ?? "",
    client: t.responsibility_note_client ?? "", visible: !!t.client_visibility, sla: t.sla_due_date ?? "", reason: "",
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await set({ data: {
        id: t.id, status: v.status as any, reason: v.reason, responsibleUserId: v.owner === UNASSIGNED ? null : v.owner,
        waitingOnType: v.type === UNASSIGNED ? null : v.type, waitingOnName: v.name || null, noteInternal: v.internal || null,
        noteClient: v.client || null, clientVisible: v.visible, slaDueDate: v.sla || null,
      } });
      toast.success("Responsibility updated."); setV({ ...v, reason: "" });
      qc.invalidateQueries({ queryKey: ["staff-tasks"] }); qc.invalidateQueries({ queryKey: ["staff-task-history", t.id] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-md border bg-card p-3">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Who is this waiting on?</div>
      <div className="flex flex-wrap gap-2">
        <Select value={v.status} onValueChange={(x) => setV({ ...v, status: x })}><SelectTrigger className="h-8 w-56" aria-label="Responsibility"><SelectValue /></SelectTrigger>
          <SelectContent>{RESPONSIBILITY_STATUSES.filter((x) => x !== "COMPLETED").map((x) => <SelectItem key={x} value={x}>{RESPONSIBILITY_LABEL[x]}</SelectItem>)}</SelectContent></Select>
        <SearchablePeoplePicker value={v.owner} onValueChange={(x) => setV({ ...v, owner: x })}><SelectTrigger className="h-8 w-48" aria-label="Responsible person"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={UNASSIGNED}>No responsible person</SelectItem>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></SearchablePeoplePicker>
        {v.status === "WAITING_ON_THIRD_PARTY" && (
          <Select value={v.type} onValueChange={(x) => setV({ ...v, type: x })}><SelectTrigger className="h-8 w-44" aria-label="Third-party type"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={UNASSIGNED}>Type not set</SelectItem>{Object.entries(THIRD_PARTY_TYPES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
        )}
        {(v.status === "WAITING_ON_THIRD_PARTY" || v.status === "WAITING_ON_INVESTOR") && (
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder={v.status === "WAITING_ON_INVESTOR" ? "Investor name (optional)" : "Name, e.g. Customers Bank (optional, internal)"} aria-label="Waiting on name" className="h-8 w-64" />
        )}
        <Input type="date" value={v.sla} onChange={(e) => setV({ ...v, sla: e.target.value })} aria-label="SLA due date" className="h-8 w-44" />
      </div>
      <Input value={v.internal} onChange={(e) => setV({ ...v, internal: e.target.value })} placeholder="Internal explanation (staff only)" aria-label="Internal explanation" className="h-8" />
      <Input value={v.client} onChange={(e) => setV({ ...v, client: e.target.value })} placeholder="Client-visible explanation (optional)" aria-label="Client-visible explanation" className="h-8" />
      <label className="flex items-center gap-2 text-xs text-foreground"><input type="checkbox" checked={v.visible} onChange={(e) => setV({ ...v, visible: e.target.checked })} /> Show this item to the fund manager</label>
      <div className="flex gap-2">
        <Input value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="Reason for change (required, kept in history)" aria-label="Reason for change" className="h-8" />
        <Button size="sm" onClick={save} disabled={busy || v.reason.trim().length < 5}>Save</Button>
      </div>
    </div>
  );
}

function NextStepQuickForm({ t }: { t: any }) {
  const run = useServerFn(transitionTask);
  const qc = useQueryClient();
  const [next, setNext] = useState("");
  const [follow, setFollow] = useState(t.follow_up_date ?? "");
  const [due, setDue] = useState(t.due_date ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await run({ data: { id: t.id, action: "set_next", payload: { nextAction: next, ...(follow ? { followUp: follow } : {}) } } });
      if (due !== (t.due_date ?? "")) await update({ data: { id: t.id, dueDate: due || null } as any });
      toast.success("Next step saved.");
      qc.invalidateQueries({ queryKey: ["staff-tasks"] }); qc.invalidateQueries({ queryKey: ["staff-task-history", t.id] });
      qc.invalidateQueries({ queryKey: ["my-action-alerts"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const update = useServerFn(updateTask);
  return (
    <div className="space-y-2 border-b p-3 last:border-0">
      <div className="text-sm font-medium text-foreground">{t.title}</div>
      <div className="text-xs text-muted-foreground">{STATUS[t.status]}{t.fundName ? ` · ${t.fundName}` : t.clientName ? ` · ${t.clientName}` : ""} · created {new Date(t.created_at).toLocaleDateString()}</div>
      <div className="flex flex-wrap items-end gap-2">
        <Input value={next} onChange={(e) => setNext(e.target.value)} placeholder="Next action" aria-label={`Next action for ${t.title}`} className="h-9 min-w-[240px] flex-1" />
        <label className="text-xs">Follow up<Input type="date" value={follow} onChange={(e) => setFollow(e.target.value)} className="h-9 w-40" /></label>
        <label className="text-xs">Target date<Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-9 w-40" /></label>
        <Button size="sm" disabled={busy || !next.trim() || !follow} onClick={save}>Save</Button>
      </div>
    </div>
  );
}
