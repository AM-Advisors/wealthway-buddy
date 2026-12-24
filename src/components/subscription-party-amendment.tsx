import { useState } from "react";
import { AmendmentEmailStatus, amendmentEmailToast } from "./amendment-email-status";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";
import { partyAmendmentsFn, partyAmendmentDetailFn, addAmendmentPartyFn, requestPartyAmendmentFn, signPartyAmendmentFn, excuseAmendmentSignerFn, finishPartyAmendmentFn, partyAmendmentCopyFn } from "@/lib/subscription-party-amendment.functions";
import { partyAmendmentProblem, partyAmendmentText, type PartyAmendmentInput, type PartyAmendment } from "@/lib/subscription-party-amendment";
const key = (id: string) => ["subscription-party-amendments", id];
type Detail = Awaited<ReturnType<typeof partyAmendmentsFn>>;
export function PartyAmendmentPanel({ onboardingId, audience }: { onboardingId: string; audience: "team" | "investor" }) {
  const load = useServerFn(partyAmendmentsFn); const qc = useQueryClient(); const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: key(onboardingId), queryFn: () => load({ data: { onboardingId } }), retry: false });
  const refresh = async () => { await qc.invalidateQueries({ queryKey: key(onboardingId) }); await qc.invalidateQueries({ queryKey: ["investor-record", onboardingId] }); };
  if (q.isError) return <p role="alert">Party amendments could not be loaded. Reload to try again.</p>;
  if (!q.data || (audience === "investor" && !q.data.amendments.length)) return null;
  return <Card><CardHeader><CardTitle className="text-lg">Subscription party amendments</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm">Add or remove a party with a separate amendment. Original agreements, investment amounts and account access stay unchanged. Replacing the investing holder requires a membership transfer.</p>
    {audience === "team" && q.data.canManage ? <Button disabled={!q.data.sources.length} onClick={() => setOpen(true)}>Prepare party amendment</Button> : null}
    {q.data.amendments.map(r => <PartyAmendmentCard key={r.id} row={r} canManage={audience === "team" && q.data!.canManage} canReview={audience === "team" && q.data!.canReview} refresh={refresh} />)}
    <PrepareDialog open={open} onOpenChange={setOpen} onboardingId={onboardingId} data={q.data} refresh={refresh} />
  </CardContent></Card>;
}
function PrepareDialog({ open, onOpenChange, onboardingId, data, refresh }: { open: boolean; onOpenChange: (v: boolean) => void; onboardingId: string; data: Detail; refresh: () => Promise<void> }) {
  const save = useServerFn(requestPartyAmendmentFn); const add = useServerFn(addAmendmentPartyFn);
  const [agreements, setAgreements] = useState<PartyAmendmentInput["agreements"]>([]); const [addedIds, setAdded] = useState<string[]>([]); const [removedIds, setRemoved] = useState<string[]>([]);
  const [reason, setReason] = useState(""); const [date, setDate] = useState(""); const [reviewed, setReviewed] = useState(false);
  const [first, setFirst] = useState(""); const [last, setLast] = useState(""); const [email, setEmail] = useState(""); const [role, setRole] = useState<"member" | "joint_owner">("member");
  const input = { onboardingId, agreements, addedIds, removedIds, reason, effectiveDate: date, reviewed };
  const issue = partyAmendmentProblem(input, data.parties);
  const text = partyAmendmentText(input, data.parties, data.sources.filter(s => agreements.some(a => a.key === s.key)));
  const mutation = useMutation({ mutationFn: () => save({ data: input }), onSuccess: async (r) => { await refresh(); onOpenChange(false); amendmentEmailToast("Amendment saved.", r.emails); }, onError: e => toast.error(e.message) });
  const addMutation = useMutation({ mutationFn: () => add({ data: { onboardingId, firstName: first, lastName: last, email, role } }), onSuccess: async r => { await refresh(); setAdded(v => [...v, r.relationshipId]); setFirst(""); setLast(""); setEmail(""); setReviewed(false); toast.success(r.underReview ? "Proposed party saved. Harmonious must review a possible existing match." : "Proposed party saved, not yet added to the subscription."); }, onError: e => toast.error(e.message) });
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>Prepare subscription party amendment</DialogTitle></DialogHeader>
    <div className="space-y-4" onChangeCapture={() => setReviewed(false)}>
      <h3 className="font-semibold">Affected signed agreements</h3>{data.sources.map(s => <label key={s.key} className="flex gap-2"><Checkbox checked={agreements.some(a => a.key === s.key)} onCheckedChange={v => { setReviewed(false); setAgreements(a => v === true ? [...a, { key: s.key, fingerprint: s.fingerprint }] : a.filter(x => x.key !== s.key)); }} /><span>{s.title} · {s.signedAt ?? "Signing date unconfirmed"}</span></label>)}
      <h3 className="font-semibold">Current and proposed parties</h3>{data.parties.map(p => <label key={p.id} className="flex gap-2"><Checkbox checked={(p.status === "active" ? removedIds : addedIds).includes(p.id)} onCheckedChange={v => { setReviewed(false); const set = p.status === "active" ? setRemoved : setAdded; set(a => v === true ? [...a, p.id] : a.filter(x => x !== p.id)); }} /><span>{p.status === "active" ? "Remove" : "Add"} {p.name} · {p.role.replaceAll("_", " ")}</span></label>)}
      <div className="space-y-2 rounded-lg border p-3"><h3 className="font-semibold">Propose a new party</h3><p className="text-sm">They remain inactive until signatures and verification are complete. A possible existing-person match requires Harmonious review.</p>
        <Label htmlFor="party-first">New party first name</Label><Input id="party-first" value={first} onChange={e => setFirst(e.target.value)} />
        <Label htmlFor="party-last">New party last name</Label><Input id="party-last" value={last} onChange={e => setLast(e.target.value)} />
        <Label htmlFor="party-email">New party email</Label><Input id="party-email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
        <RadioGroup aria-label="New party capacity" value={role} onValueChange={v => setRole(v as typeof role)}><label className="flex gap-2"><RadioGroupItem value="member" />Member</label><label className="flex gap-2"><RadioGroupItem value="joint_owner" />Joint owner</label></RadioGroup>
        <Button variant="outline" disabled={!first.trim() || !last.trim() || !email.trim() || addMutation.isPending} onClick={() => addMutation.mutate()}>Save proposed party</Button>
      </div>
      <Label htmlFor="party-effective">Party amendment effective date</Label><Input id="party-effective" type="date" value={date} onChange={e => setDate(e.target.value)} />
      <Label htmlFor="party-reason">Reason for party amendment</Label><Textarea id="party-reason" value={reason} onChange={e => setReason(e.target.value)} />
      <h3 className="font-semibold">Amendment preview</h3><p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{text}</p>
    </div>
    <label className="flex gap-2"><Checkbox checked={reviewed} onCheckedChange={v => setReviewed(v === true)} />I reviewed this exact amendment and the original agreements.</label>
    {issue ? <p role="status" className="text-sm text-destructive">{issue}</p> : null}
    <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={Boolean(issue) || !agreements.length || !reason.trim() || mutation.isPending} onClick={() => mutation.mutate()}>Request party amendment signatures</Button></div>
  </DialogContent></Dialog>;
}
export function PartyAmendmentPage({ id }: { id: string }) {
  const load = useServerFn(partyAmendmentDetailFn); const qc = useQueryClient();
  const q = useQuery({ queryKey: ["party-amendment-detail", id], queryFn: () => load({ data: { id } }), retry: false });
  if (q.error) return <p role="alert">{q.error.message}</p>;
  return q.data ? <div className="mx-auto max-w-3xl p-4"><PartyAmendmentCard row={q.data} canManage={false} canReview={false} refresh={async () => { await qc.invalidateQueries({ queryKey: ["party-amendment-detail", id] }); }} /></div> : <p>Loading amendment…</p>;
}
function PartyAmendmentCard({ row, canManage, canReview, refresh }: { row: PartyAmendment; canManage: boolean; canReview: boolean; refresh: () => Promise<void> }) {
  const sign = useServerFn(signPartyAmendmentFn); const finish = useServerFn(finishPartyAmendmentFn); const excuse = useServerFn(excuseAmendmentSignerFn); const copy = useServerFn(partyAmendmentCopyFn);
  const [name, setName] = useState(""); const [agreed, setAgreed] = useState(false); const [confirm, setConfirm] = useState<string | null>(null); const [exception, setException] = useState<string | null>(null); const [reason, setReason] = useState(""); const [file, setFile] = useState<{ fileName: string; contentType: string; base64: string } | null>(null); const [reviewed, setReviewed] = useState(false);
  const mutation = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: refresh, onError: e => toast.error(e.message) });
  return <div className="space-y-3 rounded-lg border p-4"><h3 className="text-lg font-semibold">{row.status === "effective" ? "Effective party amendment" : row.status === "cancelled" ? "Cancelled party amendment" : "Party amendment awaiting completion"}</h3><p className="whitespace-pre-wrap text-sm">{row.text}</p>
    <ul className="space-y-2">{row.signers.map(s => { const evidence = row.signatures.find(x => x.signer_key === s.key); return <li key={s.key}>{s.name} · {s.role} · {evidence ? evidence.status === "signed" ? `Signed ${evidence.recorded_at}` : `Unable to sign, evidence reviewed: ${evidence.reason}` : "Signature needed"}{row.status === "open" && !evidence && row.mySignerKeys.includes(s.key) ? <Button className="ml-2" disabled={!agreed || name.trim().length < 2} onClick={() => setConfirm(s.key)}>Sign as {s.name}</Button> : null}{row.status === "open" && !evidence && s.role === "removed" && canReview ? <Button variant="outline" className="ml-2" onClick={() => setException(s.key)}>Record inability to sign</Button> : null}</li>; })}</ul>
    {row.status === "open" && row.mySignerKeys.length ? <><Label htmlFor={`party-sign-name-${row.id}`}>Your full legal name</Label><Input id={`party-sign-name-${row.id}`} value={name} onChange={e => { setName(e.target.value); setAgreed(false); }} /><label className="flex gap-2"><Checkbox checked={agreed} onCheckedChange={v => setAgreed(v === true)} />I read and agree to this exact amendment and consent to sign electronically.</label></> : null}
    {row.problem ? <p role="status" className="text-sm">{row.problem}</p> : null}
    <Button variant="outline" onClick={() => mutation.mutate(async () => { const r = await copy({ data: { id: row.id } }); const response = await fetch(r.url); if (!response.ok) throw new Error("Couldn't download the amendment."); const blob = await response.blob(); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "subscription-party-amendment.pdf"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); })}>Download party amendment</Button>
    {canManage && row.status === "open" ? <AmendmentEmailStatus kind="party" id={row.id} onboardingId={row.onboardingId} /> : null}
    {canManage ? <Button variant="outline" className="ml-2" onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/subscription-amendment/${row.id}`).then(() => toast.success("Signing page copied. Each designated person signs in to their own account."), () => toast.error("Could not copy the signing page.")); }}>Copy signing page</Button> : null}
    {canManage ? <Link className="ml-3 text-primary underline" to="/subscription-amendment/$amendmentId" params={{ amendmentId: row.id }}>Open signing page</Link> : null}
    {canManage && row.status === "open" ? <div className="flex flex-wrap gap-2"><Button disabled={Boolean(row.problem) || mutation.isPending} onClick={() => { if (window.confirm("Apply this signed amendment to the party records? Investment amounts and account access stay unchanged.")) mutation.mutate(() => finish({ data: { id: row.id, cancel: false, reason: "" } })); }}>Make amendment effective</Button><Button variant="outline" onClick={() => { const reason = window.prompt("Reason for cancelling the amendment"); if (reason) mutation.mutate(() => finish({ data: { id: row.id, cancel: true, reason } })); }}>Cancel party amendment</Button></div> : null}
    <Dialog open={Boolean(confirm)} onOpenChange={v => { if (!v) setConfirm(null); }}><DialogContent><DialogHeader><DialogTitle>Confirm party amendment signature</DialogTitle></DialogHeader><p>Your signature is on this amendment only. Earlier agreements stay unchanged.</p><Button disabled={mutation.isPending} onClick={() => { if (confirm) mutation.mutate(async () => { await sign({ data: { id: row.id, signerKey: confirm, name, agreed, text: row.text } }); setConfirm(null); }); }}>Confirm and sign amendment</Button></DialogContent></Dialog>
    <Dialog open={Boolean(exception)} onOpenChange={v => { if (!v) setException(null); }}><DialogContent><DialogHeader><DialogTitle>Review inability to sign</DialogTitle></DialogHeader><Label htmlFor="party-exception-reason">Why cannot the removed person sign?</Label><Textarea id="party-exception-reason" value={reason} onChange={e => { setReason(e.target.value); setReviewed(false); }} /><Label htmlFor="party-exception-file">Supporting evidence</Label><Input id="party-exception-file" type="file" onChange={async e => { setReviewed(false); const f = e.target.files?.[0]; if (!f) return; if (f.size > 10 * 1024 * 1024) { toast.error("Evidence can be up to 10 MB."); return; } const bytes = new Uint8Array(await f.arrayBuffer()); let binary = ""; for (const b of bytes) binary += String.fromCharCode(b); setFile({ fileName: f.name, contentType: f.type, base64: btoa(binary) }); }} /><label className="flex gap-2"><Checkbox checked={reviewed} onCheckedChange={v => setReviewed(v === true)} />I reviewed the evidence and confirm this person is unable to sign. This is not their signature.</label><Button disabled={!file || !reviewed || reason.trim().length < 3 || mutation.isPending} onClick={() => { if (file && exception) mutation.mutate(async () => { await excuse({ data: { id: row.id, signerKey: exception, reason, file, reviewed } }); setException(null); }); }}>Record reviewed exception</Button></DialogContent></Dialog>
  </div>;
}