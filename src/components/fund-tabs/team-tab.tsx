import { invalidateFund } from "@/lib/fund-query-keys";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TEAM_PERMISSIONS, TEAM_ROLES } from "@/lib/fund-doc-templates";
import { checkTeamInviteDeliveryFn, decideFeesFn, fundTeamFn, removeTeamMemberFn, resendTeamInviteFn, saveTeamMemberFn, setFeesFn } from "@/lib/fund-tabs.functions";
import { TeamInvitationStatus } from "@/components/team-invitation-status";
import { fmtDate, toPct } from "./shared";
import { FundPersonPicker } from "@/components/fund-person-picker";
import { inviteFundPersonFn, listFundPeopleFn } from "@/lib/fund-setup-canonical.functions";

const roleLabel = (v: string) => TEAM_ROLES.find((r) => r.value === v)?.label ?? v;
const permLabel = (v: string, teamRole?: string) => teamRole === "auditor" && v === "documents" ? "View documents" : teamRole === "auditor" && v === "investors" ? "View investors" : TEAM_PERMISSIONS.find((r) => r.value === v)?.label ?? v;
const PROVIDERS = ["counsel", "auditor", "tax_preparer", "accountant"];

export function TeamTab({ fundId }: { fundId: string }) {
  const load = useServerFn(fundTeamFn);
  const q = useQuery({ queryKey: ["fund-team", fundId], queryFn: () => load({ data: { fundId } }) });
  const [editing, setEditing] = useState<any | null>(null);
  const d = q.data;
  const qc = useQueryClient();
  const checkFn = useServerFn(checkTeamInviteDeliveryFn);
  const delivery = useMutation({
    mutationFn: (id: string) => checkFn({ data: { fundId, id } }),
    onSuccess: (r) => { toast.success(r.messages ? "Delivery reports updated" : "No matching invitation reports in the last 30 days"); invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const resendFn = useServerFn(resendTeamInviteFn);
  const resend = useMutation({
    mutationFn: (id: string) => resendFn({ data: { fundId, id } }),
    onSuccess: (r: any) => { r?.status === "invited" ? toast.success("Invitation sent") : toast.error(r?.note ?? "Invitation not sent"); invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !d) return <p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Couldn't load the team."}</p>;
  const people = d.members.filter((m: any) => !PROVIDERS.includes(m.team_role));
  const providers = d.members.filter((m: any) => PROVIDERS.includes(m.team_role));

  const list = (rows: any[], empty: string) => rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
    <div className="divide-y rounded-xl border bg-card">
      {rows.map((m) => {
        const initials = String(m.full_name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]?.toUpperCase()).join("") || "?";
        return (
        <div key={m.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3 text-sm sm:flex sm:items-center">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{initials}</span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5 font-semibold">
              <span className="truncate">{m.full_name}</span>
              {m.user_id && m.user_id === d.me ? <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">You</Badge> : null}
            </p>
            <p className="truncate text-muted-foreground">{[m.email, m.phone].filter(Boolean).join(" · ") || "No contact details"}{m.company ? ` · ${m.company}` : ""}</p>
            <TeamInvitationStatus name={m.full_name} summary={m.invitationSummary} checking={delivery.isPending} check={() => delivery.mutate(m.id)} />
            {(m.permissions as string[]).length ? <div className="mt-1 flex flex-wrap gap-1">{(m.permissions as string[]).map((p) => <Badge key={p} variant={p === "authorized_signatory" ? "default" : "secondary"} className="px-1.5 py-0 text-[11px] font-normal">{permLabel(p, m.team_role)}</Badge>)}</div> : null}
          </div>
          <div className="col-span-2 flex shrink-0 items-center justify-end gap-1">
            {!m.user_id && m.email && !["gp", "manager"].includes(m.team_role) && (
              <Button size="sm" variant="ghost" disabled={resend.isPending} onClick={() => resend.mutate(m.id)}>{m.invited_at ? "Resend" : "Send invite"}</Button>
            )}
            <Button size="sm" variant="ghost" className="font-medium text-muted-foreground" onClick={() => setEditing(m)}>{roleLabel(m.team_role)} <span aria-hidden>▾</span></Button>
          </div>
        </div>
        );
      })}
    </div>
  );

  const mine = d.members.find((m: any) => m.user_id === d.me && !m.roles_confirmed_at);
  return (
    <div className="space-y-5">
      {mine && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Confirm your role on this fund</CardTitle>
            <CardDescription>
              You were added to the Team because you requested this fund. Check your role and permissions: are you the GP or a manager, an authorized signatory, and do you need banking access?
            </CardDescription>
          </CardHeader>
          <CardContent><Button size="sm" onClick={() => setEditing(mine)}>Review my role</Button></CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:justify-between">
          <div>
            <CardTitle className="text-base">Manager / GP and team</CardTitle>
            <CardDescription>Give each person the permissions they need. Authorized signatory is a permission.</CardDescription>
          </div>
          <Button size="sm" onClick={() => setEditing({ team_role: "member", permissions: ["view"] })}>Add team member</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {d.signedInManagers.length > 0 && <p className="text-xs text-muted-foreground">Signed-in fund managers: {d.signedInManagers.map((m: any) => m.name).join(", ")}</p>}
          {list(people, "No Manager / GP details yet. Add the GP first.")}
          {editing && !PROVIDERS.includes(editing.team_role) && <MemberEditor key={editing.id ?? `new-${editing.team_role}`} fundId={fundId} member={editing} onClose={() => setEditing(null)} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:justify-between">
          <div>
            <CardTitle className="text-base">Counsel, auditor, tax preparer and accountant</CardTitle>
            <CardDescription>Type the firm name, then add the people from that firm who need to be on the platform.</CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => setEditing({ firm: true, team_role: "counsel", permissions: [] })}>Add firm</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {editing?.firm && <FirmEditor fundId={fundId} onClose={() => setEditing(null)} />}
          {providerFirms(providers).length === 0 && !editing?.firm && <p className="text-sm text-muted-foreground">No firms added yet.</p>}
          {providerFirms(providers).map((g) => (
            <div key={g.key} className="rounded-md border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
                <p className="text-sm font-medium">{g.firm} <span className="font-normal text-muted-foreground">· {roleLabel(g.role)}</span></p>
                <Button size="sm" variant="outline" onClick={() => setEditing({ team_role: g.role, company: g.firm, permissions: ["view"] })}>Add person</Button>
              </div>
              <div className="p-2">{list(g.people, "No people from this firm yet.")}</div>
            </div>
          ))}
          {editing && !editing.firm && PROVIDERS.includes(editing.team_role) && <MemberEditor key={editing.id ?? `new-${editing.team_role}-${editing.company ?? ""}`} fundId={fundId} member={editing} onClose={() => setEditing(null)} />}
        </CardContent>
      </Card>

    </div>
  );
}

// A firm entry is a provider row whose name is the firm itself; people from the firm share its company and role.
function providerFirms(rows: any[]) {
  const groups = new Map<string, { key: string; firm: string; role: string; people: any[] }>();
  for (const m of rows) {
    const firm = (m.company || m.full_name || "").trim();
    const key = `${m.team_role}|${firm.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { key, firm, role: m.team_role, people: [] });
    if (m.full_name?.trim().toLowerCase() !== firm.toLowerCase() || m.email) groups.get(key)!.people.push(m);
  }
  return [...groups.values()];
}

function FirmEditor({ fundId, onClose }: { fundId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveTeamMemberFn);
  const [firm, setFirm] = useState("");
  const [role, setRole] = useState("counsel");
  const m = useMutation({
    mutationFn: () => save({ data: { fundId, id: null, fullName: firm.trim(), email: "", phone: "", company: firm.trim(), teamRole: role as any, permissions: [] } }),
    onSuccess: () => { toast.success("Firm added: now add its people"); invalidateFund(qc, fundId); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="grid gap-3 rounded-md border border-primary/40 p-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
      <div className="space-y-1"><Label>Firm name</Label><Input autoFocus value={firm} onChange={(e) => setFirm(e.target.value)} placeholder="e.g. Smith & Lee LLP" /></div>
      <div className="space-y-1"><Label>Role</Label>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>{PROVIDERS.map((v) => <SelectItem key={v} value={v}>{roleLabel(v)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button disabled={m.isPending || firm.trim().length < 2} onClick={() => m.mutate()}>Save firm</Button>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

function MemberEditor({ fundId, member, onClose }: { fundId: string; member: any; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveTeamMemberFn);
  const remove = useServerFn(removeTeamMemberFn);
  const loadPeople = useServerFn(listFundPeopleFn);
  const invite = useServerFn(inviteFundPersonFn);
  const resendTeam = useServerFn(resendTeamInviteFn);
  const pq = useQuery({ queryKey: ["fund-people", fundId], queryFn: () => loadPeople({ data: { offeringId: fundId } }), enabled: !member.id });
  const [pick, setPick] = useState("");
  const [sendInvite, setSendInvite] = useState(false);
  const [f, setF] = useState({ fullName: member.full_name ?? "", email: member.email ?? "", phone: member.phone ?? "", company: member.company ?? "", teamRole: member.team_role, permissions: new Set<string>(member.permissions ?? []) });
  const done = () => { invalidateFund(qc, fundId); onClose(); };
  const m = useMutation({
    mutationFn: () => save({ data: { fundId, id: member.id ?? null, fullName: f.fullName, email: f.email, phone: f.phone, company: f.company, teamRole: f.teamRole, permissions: [...f.permissions] as any } }),
    onSuccess: async (res: any) => {
      if (res?.signerNote) toast.warning(res.signerNote);
      qc.invalidateQueries({ queryKey: ["fund-signatories", fundId] });
      const mi = res?.managerInvite;
      if (mi?.status === "invited") toast.success(`Saved. ${mi.note}`);
      else if (mi?.note) toast.warning(mi.note);
      if (mi?.status === "invited" || mi?.status === "access_given") {
        // The fund manager invitation already covers signing in; no second email.
      } else if (res?.teamInvite?.status === "invited") toast.success(res.teamInvite.kind === "access_notice" ? "Saved. They already have an account, so we emailed them that they were added." : "Saved and sign-up invitation sent");
      else if (res?.teamInvite?.status === "failed") toast.error(`Saved, but the invitation wasn't sent: ${res.teamInvite.note}`);
      else if (sendInvite) {
        // Someone already a company contact keeps that invite; anyone else gets a fund-only invite
        // so adding them to this fund's team never opens the company's other funds.
        try {
          if (pick.startsWith("contact:")) await invite({ data: { offeringId: fundId, contactKey: pick, fullName: f.fullName, email: f.email } });
          else {
            const r: any = await resendTeam({ data: { fundId, id: res.memberId } });
            if (r?.status === "failed") throw new Error(r.note);
            if (r?.status === "skipped") { toast.success("Saved"); done(); return; }
          }
          toast.success("Saved and invitation sent");
        }
        catch (e: any) { toast.error(`Saved, but the invitation wasn't sent: ${e.message}`); }
      } else if (!mi?.note) toast.success("Saved");
      done();
    }, onError: (e: Error) => toast.error(e.message),
  });
  // Saving emails the person when they're new to the team, or haven't been invited yet and have no account.
  const invites = !!f.email.trim() && (!member.id || (!member.user_id && !member.invited_at));
  const r = useMutation({ mutationFn: () => remove({ data: { fundId, id: member.id } }), onSuccess: () => { toast.success("Removed"); done(); }, onError: (e: Error) => toast.error(e.message) });
  return (
    <Card className="border-primary/40">
      <CardHeader><CardTitle className="text-base">{member.id ? "Edit" : "Add"} person</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {!member.id && (pq.data?.people.length ?? 0) > 0 && (
          <div className="space-y-1">
            <Label>Choose someone already on file, or fill in a new person below</Label>
            <FundPersonPicker people={pq.data!.people.map((p) => ({ ...p, detail: p.title ?? p.email }))} value={pick} empty="" onChange={(k) => {
              setPick(k);
              const p = pq.data!.people.find((x) => x.key === k);
              if (p) setF({ ...f, fullName: p.name, email: p.email ?? "" });
            }} />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Name</Label><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
          <div className="space-y-1"><Label>Role</Label>
            <Select value={f.teamRole} onValueChange={(v) => setF({ ...f, teamRole: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{TEAM_ROLES.map((x) => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label>Email</Label><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div className="space-y-1"><Label>Phone</Label><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Company / firm</Label><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></div>
        </div>
        <div className="space-y-1">
          <Label>Permissions</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {TEAM_PERMISSIONS.map((p) => (
              <label key={p.value} className="flex items-center gap-2 text-sm">
                <Checkbox checked={f.permissions.has(p.value)} onCheckedChange={() => { const n = new Set(f.permissions); n.has(p.value) ? n.delete(p.value) : n.add(p.value); setF({ ...f, permissions: n }); }} />
                {permLabel(p.value, f.teamRole)}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{f.teamRole === "auditor" ? "Auditor banking, books and document access is read-only. It never permits uploads, edits, approvals or money actions." : "These record who does what on the fund. Portal sign-in access is still granted separately."}</p>
        </div>
        {f.email.trim() && pq.data?.people.find((p) => p.key === pick)?.kyc !== "verified" && (
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={sendInvite} onCheckedChange={(v) => setSendInvite(v === true)} />
            <span>Send identity check and onboarding invitation<span className="block text-xs text-muted-foreground">Emails a sign-in link; they complete their own ID check when they sign in.</span></span>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={m.isPending || f.fullName.trim().length < 2} onClick={() => m.mutate()}>{m.isPending ? "Saving…" : invites ? "Save & invite" : "Save"}</Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {member.id && <Button variant="destructive" className="ml-auto" disabled={r.isPending} onClick={() => r.mutate()}>Remove</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

export function FeesSection({ fundId }: { fundId: string }) {
  const load = useServerFn(fundTeamFn);
  const q = useQuery({ queryKey: ["fund-team", fundId], queryFn: () => load({ data: { fundId } }) });
  if (!q.data) return null;
  return <FeesCard fundId={fundId} d={q.data} />;
}

function FeesCard({ fundId, d }: { fundId: string; d: any }) {
  const qc = useQueryClient();
  const set = useServerFn(setFeesFn);
  const decide = useServerFn(decideFeesFn);
  const a = d.activeFee;
  const [f, setF] = useState({ mgmt: a?.management_fee_pct?.toString() ?? "", basis: a?.management_fee_basis ?? "Committed capital", carry: a?.carry_pct?.toString() ?? "", hurdle: a?.hurdle_pct?.toString() ?? "", notes: "" });
  const m = useMutation({
    mutationFn: () => set({ data: { fundId, managementFeePct: toPct(f.mgmt), managementFeeBasis: f.basis, carryPct: toPct(f.carry), hurdlePct: toPct(f.hurdle), notes: f.notes } }),
    onSuccess: (r) => { toast.success(r.applied ? "Fees updated" : "Sent to Harmonious for approval"); invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const dm = useMutation({
    mutationFn: (approve: boolean) => decide({ data: { feeId: d.pendingFee.id, approve } }),
    onSuccess: () => invalidateFund(qc, fundId), onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Management fee and carried interest</CardTitle>
        <CardDescription>
          {d.investorsSigned ? "An investor has signed fund documents, so changes go to Harmonious for approval first." : "No investor has signed yet, so changes take effect immediately."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">Current: {a ? `${a.management_fee_pct ?? "-"}% management fee (${a.management_fee_basis ?? "basis not set"}) · ${a.carry_pct ?? "-"}% carry${a.hurdle_pct != null ? ` · ${a.hurdle_pct}% hurdle` : ""}` : "Not set yet"}</p>
        {d.pendingFee && (
          <div className="rounded-md border border-primary/40 p-3 text-sm">
            <p>Waiting for Harmonious approval: {d.pendingFee.management_fee_pct ?? "-"}% management fee · {d.pendingFee.carry_pct ?? "-"}% carry (requested {fmtDate(d.pendingFee.created_at)})</p>
            {d.staff && <div className="mt-2 flex gap-2"><Button size="sm" onClick={() => dm.mutate(true)}>Approve</Button><Button size="sm" variant="outline" onClick={() => dm.mutate(false)}>Reject</Button></div>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1"><Label>Management fee %</Label><Input inputMode="decimal" value={f.mgmt} onChange={(e) => setF({ ...f, mgmt: e.target.value })} placeholder="2" /></div>
          <div className="space-y-1"><Label>Fee basis</Label><Input value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })} /></div>
          <div className="space-y-1"><Label>Carried interest %</Label><Input inputMode="decimal" value={f.carry} onChange={(e) => setF({ ...f, carry: e.target.value })} placeholder="20" /></div>
          <div className="space-y-1"><Label>Hurdle % (optional)</Label><Input inputMode="decimal" value={f.hurdle} onChange={(e) => setF({ ...f, hurdle: e.target.value })} /></div>
        </div>
        <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Notes (who receives carry, splits, etc.)" maxLength={2000} />
        <Button disabled={m.isPending} onClick={() => m.mutate()}>{d.investorsSigned ? "Request change" : "Save fees"}</Button>
      </CardContent>
    </Card>
  );
}
